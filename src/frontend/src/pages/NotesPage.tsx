import {
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  ExternalLink,
  FilePlus,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  GripVertical,
  History,
  Inbox,
  Keyboard,
  List,
  Pencil,
  RotateCcw,
  Save,
  Search,
  Star,
  Trash2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, ApiError } from "../api/client";
import { MarkdownEditor } from "../components/MarkdownEditor";
import { MarkdownHelpPanel, type MarkdownHelpTab } from "../components/MarkdownHelpPanel";
import { MarkdownView } from "../components/MarkdownView";
import { NoteVersionHistoryModal } from "../components/NoteVersionHistoryModal";
import type {
  NoteDetail,
  NoteFolder,
  NoteSummary,
  RetrospectiveAction,
  TrashedNote,
  TrashedNoteFolder,
} from "../types/api";
import { formatJstDateTime } from "../utils/datetime";
import { hasMarkdownHeadings, resolveEffectiveShowToc } from "../utils/markdown";
import {
  TRASH_RETENTION_DAYS,
  formatTrashDateTime,
  getRemainingTrashDays,
} from "../utils/trash";
import { openNotePopout, subscribeNoteUpdated } from "../utils/notePopout";
import {
  DEFAULT_SIDEBAR_WIDTH,
  MAX_SIDEBAR_WIDTH,
  MIN_SIDEBAR_WIDTH,
  type NoteFolderTreeNode,
  type NoteTreeDragItem,
  buildNoteTree,
  calculateNotesPaneHeight,
  canDropOnFolder,
  clampSidebarWidth,
  collectFolderDescendantIds,
  countFolderDescendants,
  filterNoteTree,
  getFavoriteNotes,
} from "../utils/noteTree";

const SIDEBAR_WIDTH_STORAGE_KEY = "track_flow_notes_sidebar_width";
const DND_MIME_TYPE = "application/x-trackflow-note-item";

function parseDragItem(dataTransfer: DataTransfer | null): NoteTreeDragItem | null {
  if (!dataTransfer) return null;
  const raw = dataTransfer.getData(DND_MIME_TYPE);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<NoteTreeDragItem>;
    if (
      (parsed.kind === "folder" || parsed.kind === "note") &&
      typeof parsed.id === "number" &&
      Number.isInteger(parsed.id)
    ) {
      return { kind: parsed.kind, id: parsed.id };
    }
  } catch {
    // ignore invalid payload
  }
  return null;
}

function loadInitialSidebarWidth(): number {
  try {
    const raw = window.localStorage.getItem(SIDEBAR_WIDTH_STORAGE_KEY);
    if (!raw) return DEFAULT_SIDEBAR_WIDTH;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? clampSidebarWidth(parsed) : DEFAULT_SIDEBAR_WIDTH;
  } catch {
    return DEFAULT_SIDEBAR_WIDTH;
  }
}

export function NotesPage() {
  const [searchParams] = useSearchParams();
  const [folders, setFolders] = useState<NoteFolder[]>([]);
  const [notes, setNotes] = useState<NoteSummary[]>([]);
  const [loadingTree, setLoadingTree] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [keyword, setKeyword] = useState("");
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [favoritesExpanded, setFavoritesExpanded] = useState(false);

  // Selected note & editor state
  const [selectedNoteId, setSelectedNoteId] = useState<number | null>(null);
  const [selectedNote, setSelectedNote] = useState<NoteDetail | null>(null);
  const [loadingNote, setLoadingNote] = useState(false);
  const [mode, setMode] = useState<"view" | "edit" | "create">("view");
  const [draftTitle, setDraftTitle] = useState("");
  const [draftContent, setDraftContent] = useState("");
  const [draftFolderId, setDraftFolderId] = useState<string>("");
  const [draftIsFavorite, setDraftIsFavorite] = useState(false);
  const [saving, setSaving] = useState(false);

  // Folder modal (create or edit name & parent)
  const [folderModal, setFolderModal] = useState<
    | { kind: "create"; parentId: number | null; parentName: string | null }
    | { kind: "edit"; folder: NoteFolder }
    | null
  >(null);
  const [folderNameInput, setFolderNameInput] = useState("");
  const [folderParentInput, setFolderParentInput] = useState<string>("");

  // Drag & Drop state for moving folders and notes
  const [draggingItem, setDraggingItem] = useState<NoteTreeDragItem | null>(null);
  const draggingItemRef = useRef<NoteTreeDragItem | null>(null);
  const [dropTarget, setDropTarget] = useState<
    { kind: "folder"; id: number } | { kind: "root" } | null
  >(null);
  const [moving, setMoving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Resizable split pane & dynamic viewport height state
  const [sidebarWidth, setSidebarWidth] = useState<number>(loadInitialSidebarWidth);
  const [isResizing, setIsResizing] = useState(false);
  const [paneHeight, setPaneHeight] = useState<number | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  // Knowledge action candidates for notes (manual reflection)
  const [noteCandidates, setNoteCandidates] = useState<RetrospectiveAction[]>([]);
  const [showCandidates, setShowCandidates] = useState(true);
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [activeHelpTab, setActiveHelpTab] = useState<MarkdownHelpTab | null>(null);
  const [showToc, setShowToc] = useState(true);
  const hasTocHeadings = useMemo(
    () => hasMarkdownHeadings(selectedNote?.content ?? ""),
    [selectedNote?.content],
  );
  const effectiveShowToc = resolveEffectiveShowToc(showToc, hasTocHeadings);

  // Trash tab state
  const [activeTab, setActiveTab] = useState<"notes" | "trash">("notes");
  const [trashedFolders, setTrashedFolders] = useState<TrashedNoteFolder[]>([]);
  const [trashedNotes, setTrashedNotes] = useState<TrashedNote[]>([]);
  const [loadingTrash, setLoadingTrash] = useState(false);
  const [selectedTrashFolderIds, setSelectedTrashFolderIds] = useState<Set<number>>(new Set());
  const [selectedTrashNoteIds, setSelectedTrashNoteIds] = useState<Set<number>>(new Set());

  const loadTrash = useCallback(async (silent = false) => {
    if (!silent) setLoadingTrash(true);
    try {
      const data = await api.getNoteTrash();
      setTrashedFolders(data.folders);
      setTrashedNotes(data.notes);
      setSelectedTrashFolderIds((prev) => {
        const valid = new Set(data.folders.map((f) => f.id));
        const next = new Set<number>();
        for (const id of prev) if (valid.has(id)) next.add(id);
        return next;
      });
      setSelectedTrashNoteIds((prev) => {
        const valid = new Set(data.notes.map((n) => n.id));
        const next = new Set<number>();
        for (const id of prev) if (valid.has(id)) next.add(id);
        return next;
      });
    } catch (err) {
      if (!silent) {
        setError(err instanceof ApiError ? err.message : "ゴミ箱の取得に失敗しました。");
      }
    } finally {
      if (!silent) setLoadingTrash(false);
    }
  }, []);

  useEffect(() => {
    void loadTrash(true);
  }, [loadTrash]);

  const loadNoteCandidates = useCallback(async () => {
    try {
      const items = await api.listActionCandidates({
        target: "knowledge",
        include_completed: false,
      });
      setNoteCandidates(items);
    } catch {
      // Optional panel; keep notes page usable even if ledger endpoint is unavailable
    }
  }, []);

  useEffect(() => {
    void loadNoteCandidates();
  }, [loadNoteCandidates]);

  const handleMarkCandidateReflected = async (action: RetrospectiveAction) => {
    setError(null);
    try {
      await api.updateRetrospectiveActionFlags(action.id, { note_reflected: true });
      setStatusMessage(`「${action.title}」をノート反映済みにしました。`);
      await loadNoteCandidates();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "反映済みフラグの更新に失敗しました。");
    }
  };

  const loadTree = useCallback(async () => {
    setError(null);
    try {
      const data = await api.getNoteTree();
      setFolders(data.folders);
      setNotes(data.notes);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "ノートツリーの取得に失敗しました。");
    } finally {
      setLoadingTree(false);
    }
  }, []);

  useEffect(() => {
    void loadTree();
  }, [loadTree]);

  const loadNote = useCallback(async (noteId: number) => {
    setLoadingNote(true);
    setError(null);
    try {
      const detail = await api.getNote(noteId);
      setSelectedNote(detail);
      setSelectedNoteId(detail.id);
      setMode("view");
      if (detail.ancestors.length > 0) {
        setExpanded((prev) => {
          const next = new Set(prev);
          for (const anc of detail.ancestors) {
            next.add(anc.id);
          }
          return next;
        });
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "ノートの取得に失敗しました。");
    } finally {
      setLoadingNote(false);
    }
  }, []);

  const queryNoteId = searchParams.get("noteId");
  useEffect(() => {
    if (!queryNoteId) return;
    const parsed = Number(queryNoteId);
    if (Number.isInteger(parsed) && parsed > 0) {
      void loadNote(parsed);
    }
  }, [queryNoteId, loadNote]);

  // Sync changes saved in a popout window
  useEffect(() => {
    return subscribeNoteUpdated((updatedNoteId) => {
      void loadTree();
      if (selectedNoteId === updatedNoteId && mode === "view") {
        void loadNote(updatedNoteId);
      }
    });
  }, [loadTree, loadNote, selectedNoteId, mode]);

  // Mouse drag resizing for left/right pane divider
  useEffect(() => {
    if (!isResizing) return;

    const handleMouseMove = (e: MouseEvent) => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const nextWidth = clampSidebarWidth(e.clientX - rect.left);
      setSidebarWidth(nextWidth);
    };

    const handleMouseUp = () => {
      setIsResizing(false);
      try {
        window.localStorage.setItem(SIDEBAR_WIDTH_STORAGE_KEY, String(sidebarWidth));
      } catch {
        // ignore storage failure
      }
    };

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };
  }, [isResizing, sidebarWidth]);

  useEffect(() => {
    if (!isResizing) {
      try {
        window.localStorage.setItem(SIDEBAR_WIDTH_STORAGE_KEY, String(sidebarWidth));
      } catch {
        // ignore storage failure
      }
    }
  }, [sidebarWidth, isResizing]);

  // Dynamically size split-pane height so its bottom stays a fixed distance above viewport bottom
  const updatePaneHeight = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setPaneHeight(calculateNotesPaneHeight(window.innerHeight, rect.top));
  }, []);

  useEffect(() => {
    if (activeTab !== "notes") return;
    updatePaneHeight();
    const rafId = window.requestAnimationFrame(updatePaneHeight);
    window.addEventListener("resize", updatePaneHeight);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("resize", updatePaneHeight);
    };
  }, [
    activeTab,
    updatePaneHeight,
    showCandidates,
    noteCandidates.length,
    error,
    statusMessage,
    loadingTree,
  ]);

  const filtered = useMemo(
    () => filterNoteTree(folders, notes, keyword),
    [folders, notes, keyword],
  );
  const tree = useMemo(
    () => buildNoteTree(filtered.folders, filtered.notes),
    [filtered.folders, filtered.notes],
  );
  const favoriteNotes = useMemo(() => getFavoriteNotes(filtered.notes), [filtered.notes]);
  const allFavoriteNotes = useMemo(() => getFavoriteNotes(notes), [notes]);

  // Flattened folder options with indented path labels for select inputs
  const folderOptions = useMemo(() => {
    const fullTree = buildNoteTree(folders, []);
    const out: Array<{ id: number; label: string }> = [];
    const walk = (nodes: NoteFolderTreeNode[], prefix: string) => {
      for (const node of nodes) {
        const label = prefix ? `${prefix} / ${node.folder.name}` : node.folder.name;
        out.push({ id: node.folder.id, label });
        walk(node.folders, label);
      }
    };
    walk(fullTree.folders, "");
    return out;
  }, [folders]);

  const editableParentOptions = useMemo(() => {
    if (!folderModal || folderModal.kind !== "edit") return folderOptions;
    const forbiddenIds = collectFolderDescendantIds(folderModal.folder.id, folders);
    return folderOptions.filter((opt) => !forbiddenIds.has(opt.id));
  }, [folderModal, folderOptions, folders]);

  const toggleExpand = (folderId: number) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(folderId)) next.delete(folderId);
      else next.add(folderId);
      return next;
    });
  };

  const hasFolders = folders.length > 0 || allFavoriteNotes.length > 0;
  const allFoldersExpanded = useMemo(
    () =>
      hasFolders &&
      folders.every((f) => expanded.has(f.id)) &&
      (allFavoriteNotes.length === 0 || favoritesExpanded),
    [hasFolders, folders, expanded, allFavoriteNotes.length, favoritesExpanded],
  );

  const handleToggleExpandAll = () => {
    if (!hasFolders) return;
    if (allFoldersExpanded) {
      setExpanded(new Set());
      setFavoritesExpanded(false);
    } else {
      setExpanded(new Set(folders.map((f) => f.id)));
      setFavoritesExpanded(true);
    }
  };

  const handleToggleFavorite = async (
    note: Pick<NoteSummary, "id" | "title" | "is_favorite">,
  ) => {
    const nextFav = !Boolean(note.is_favorite);
    const prevNotes = notes;
    const prevSelected = selectedNote;
    setError(null);
    setNotes((curr) =>
      curr.map((n) => (n.id === note.id ? { ...n, is_favorite: nextFav } : n)),
    );
    if (selectedNote && selectedNote.id === note.id) {
      setSelectedNote({ ...selectedNote, is_favorite: nextFav });
    }
    try {
      const updated = await api.updateNote(note.id, { is_favorite: nextFav });
      if (selectedNote && selectedNote.id === note.id) {
        setSelectedNote(updated);
      }
    } catch (err) {
      setNotes(prevNotes);
      setSelectedNote(prevSelected);
      setError(err instanceof ApiError ? err.message : "お気に入り設定の更新に失敗しました。");
    }
  };

  const startCreateNote = (folderId: number | null) => {
    setError(null);
    setDraftTitle("");
    setDraftContent("");
    setDraftFolderId(folderId !== null ? String(folderId) : "");
    setDraftIsFavorite(false);
    setActiveHelpTab(null);
    setMode("create");
    if (folderId !== null) {
      setExpanded((prev) => {
        const next = new Set(prev);
        next.add(folderId);
        return next;
      });
    }
  };

  const startEditNote = () => {
    if (!selectedNote) return;
    setError(null);
    setDraftTitle(selectedNote.title);
    setDraftContent(selectedNote.content);
    setDraftFolderId(selectedNote.folder_id !== null ? String(selectedNote.folder_id) : "");
    setDraftIsFavorite(Boolean(selectedNote.is_favorite));
    setActiveHelpTab(null);
    setMode("edit");
  };

  const handleSaveNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftTitle.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const folderId = draftFolderId ? Number(draftFolderId) : null;
      if (mode === "create") {
        const created = await api.createNote({
          title: draftTitle.trim(),
          content: draftContent,
          folder_id: folderId,
          is_favorite: draftIsFavorite,
        });
        await loadTree();
        setSelectedNote(created);
        setSelectedNoteId(created.id);
        setMode("view");
      } else if (mode === "edit" && selectedNote) {
        const updated = await api.updateNote(selectedNote.id, {
          title: draftTitle.trim(),
          content: draftContent,
          folder_id: folderId,
          is_favorite: draftIsFavorite,
        });
        await loadTree();
        setSelectedNote(updated);
        setSelectedNoteId(updated.id);
        setMode("view");
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "ノートの保存に失敗しました。");
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteNote = async (noteId: number, title: string) => {
    if (
      !window.confirm(
        `ノート「${title}」をゴミ箱へ移動しますか？（${TRASH_RETENTION_DAYS}日間保持され、復元できます）`,
      )
    )
      return;
    setError(null);
    try {
      await api.deleteNote(noteId);
      await Promise.all([loadTree(), loadTrash(true)]);
      setStatusMessage(`ノート「${title}」をゴミ箱へ移動しました。`);
      if (selectedNoteId === noteId) {
        setSelectedNoteId(null);
        setSelectedNote(null);
        setMode("view");
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "ノートの削除に失敗しました。");
    }
  };

  const openCreateFolderModal = (parentId: number | null, parentName: string | null) => {
    setFolderNameInput("");
    setFolderParentInput(parentId !== null ? String(parentId) : "");
    setFolderModal({ kind: "create", parentId, parentName });
  };

  const openEditFolderModal = (folder: NoteFolder) => {
    setFolderNameInput(folder.name);
    setFolderParentInput(folder.parent_id !== null ? String(folder.parent_id) : "");
    setFolderModal({ kind: "edit", folder });
  };

  const handleSubmitFolderModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!folderModal || !folderNameInput.trim()) return;
    setError(null);
    setStatusMessage(null);
    try {
      if (folderModal.kind === "create") {
        await api.createNoteFolder({
          name: folderNameInput.trim(),
          parent_id: folderModal.parentId,
        });
        if (folderModal.parentId !== null) {
          setExpanded((prev) => {
            const next = new Set(prev);
            next.add(folderModal.parentId!);
            return next;
          });
        }
      } else {
        const nextParentId = folderParentInput ? Number(folderParentInput) : null;
        await api.updateNoteFolder(folderModal.folder.id, {
          name: folderNameInput.trim(),
          parent_id: nextParentId,
        });
        if (nextParentId !== null) {
          setExpanded((prev) => {
            const next = new Set(prev);
            next.add(nextParentId);
            return next;
          });
        }
      }
      setFolderModal(null);
      setFolderNameInput("");
      setFolderParentInput("");
      await loadTree();
      if (selectedNoteId !== null && mode === "view") {
        const detail = await api.getNote(selectedNoteId);
        setSelectedNote(detail);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "フォルダの保存に失敗しました。");
    }
  };

  const handleMoveItem = useCallback(
    async (item: NoteTreeDragItem, targetFolderId: number | null) => {
      if (moving) return;
      if (!canDropOnFolder(item, targetFolderId, folders, notes)) return;

      const prevFolders = folders;
      const prevNotes = notes;
      const targetFolderName =
        targetFolderId !== null
          ? (folders.find((f) => f.id === targetFolderId)?.name ?? "フォルダ")
          : null;
      const itemLabel =
        item.kind === "folder"
          ? (folders.find((f) => f.id === item.id)?.name ?? "フォルダ")
          : (notes.find((n) => n.id === item.id)?.title ?? "ノート");

      setMoving(true);
      setError(null);
      setStatusMessage(null);

      // Optimistic UI update
      if (item.kind === "folder") {
        setFolders((curr) =>
          curr.map((f) => (f.id === item.id ? { ...f, parent_id: targetFolderId } : f)),
        );
      } else {
        setNotes((curr) =>
          curr.map((n) => (n.id === item.id ? { ...n, folder_id: targetFolderId } : n)),
        );
      }
      if (targetFolderId !== null) {
        setExpanded((prev) => {
          const next = new Set(prev);
          next.add(targetFolderId);
          return next;
        });
      }

      try {
        if (item.kind === "folder") {
          await api.updateNoteFolder(item.id, { parent_id: targetFolderId });
        } else {
          await api.updateNote(item.id, { folder_id: targetFolderId });
        }
        await loadTree();
        if (selectedNoteId !== null) {
          if (mode === "view") {
            try {
              const detail = await api.getNote(selectedNoteId);
              setSelectedNote(detail);
            } catch {
              // ignore if note is no longer available
            }
          } else if (mode === "edit" && item.kind === "note" && item.id === selectedNoteId) {
            setDraftFolderId(targetFolderId !== null ? String(targetFolderId) : "");
          }
        }
        setStatusMessage(
          targetFolderName !== null
            ? `「${itemLabel}」を「${targetFolderName}」へ移動しました。`
            : `「${itemLabel}」をトップ直下へ移動しました。`,
        );
      } catch (err) {
        setFolders(prevFolders);
        setNotes(prevNotes);
        setError(err instanceof ApiError ? err.message : "移動に失敗しました。");
      } finally {
        setMoving(false);
      }
    },
    [folders, loadTree, mode, moving, notes, selectedNoteId],
  );

  const handleDragStartItem = (e: React.DragEvent, item: NoteTreeDragItem) => {
    if (moving) {
      e.preventDefault();
      return;
    }
    e.stopPropagation();
    draggingItemRef.current = item;
    setDraggingItem(item);
    setDropTarget(null);
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData(DND_MIME_TYPE, JSON.stringify(item));
    e.dataTransfer.setData("text/plain", `${item.kind}:${item.id}`);
  };

  const handleDragEndItem = () => {
    draggingItemRef.current = null;
    setDraggingItem(null);
    setDropTarget(null);
  };

  const getActiveDragItem = (e: React.DragEvent): NoteTreeDragItem | null => {
    return draggingItemRef.current ?? parseDragItem(e.dataTransfer);
  };

  const handleFolderDragOver = (e: React.DragEvent, folderId: number) => {
    const active = getActiveDragItem(e);
    if (!active) return;
    e.stopPropagation();
    if (!canDropOnFolder(active, folderId, folders, notes)) {
      if (dropTarget?.kind === "folder" && dropTarget.id === folderId) {
        setDropTarget(null);
      }
      return;
    }
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    if (dropTarget?.kind !== "folder" || dropTarget.id !== folderId) {
      setDropTarget({ kind: "folder", id: folderId });
    }
  };

  const handleFolderDragLeave = (e: React.DragEvent, folderId: number) => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    if (dropTarget?.kind === "folder" && dropTarget.id === folderId) {
      setDropTarget(null);
    }
  };

  const handleFolderDrop = (e: React.DragEvent, folderId: number) => {
    e.preventDefault();
    e.stopPropagation();
    const active = getActiveDragItem(e);
    draggingItemRef.current = null;
    setDraggingItem(null);
    setDropTarget(null);
    if (active) {
      void handleMoveItem(active, folderId);
    }
  };

  const handleRootDragOver = (e: React.DragEvent) => {
    const active = getActiveDragItem(e);
    if (!active) return;
    if (!canDropOnFolder(active, null, folders, notes)) {
      if (dropTarget?.kind === "root") {
        setDropTarget(null);
      }
      return;
    }
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    if (dropTarget?.kind !== "root") {
      setDropTarget({ kind: "root" });
    }
  };

  const handleRootDragLeave = (e: React.DragEvent) => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    if (dropTarget?.kind === "root") {
      setDropTarget(null);
    }
  };

  const handleRootDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const active = getActiveDragItem(e);
    draggingItemRef.current = null;
    setDraggingItem(null);
    setDropTarget(null);
    if (active) {
      void handleMoveItem(active, null);
    }
  };

  const handleDeleteFolder = async (folder: NoteFolder) => {
    const { folderCount, noteCount } = countFolderDescendants(folder.id, folders, notes);
    const detailText =
      folderCount > 0 || noteCount > 0
        ? `\n配下の子フォルダ ${folderCount} 件・ノート ${noteCount} 件も一緒にゴミ箱へ移動します。`
        : "";
    if (
      !window.confirm(
        `フォルダ「${folder.name}」をゴミ箱へ移動しますか？（${TRASH_RETENTION_DAYS}日間保持され、復元できます）${detailText}`,
      )
    )
      return;

    setError(null);
    try {
      await api.deleteNoteFolder(folder.id);
      const [data] = await Promise.all([api.getNoteTree(), loadTrash(true)]);
      setFolders(data.folders);
      setNotes(data.notes);
      setStatusMessage(`フォルダ「${folder.name}」をゴミ箱へ移動しました。`);
      if (selectedNoteId !== null && !data.notes.some((n) => n.id === selectedNoteId)) {
        setSelectedNoteId(null);
        setSelectedNote(null);
        setMode("view");
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "フォルダの削除に失敗しました。");
    }
  };

  const handleRestoreNote = async (note: TrashedNote) => {
    setError(null);
    try {
      await api.restoreNote(note.id);
      setStatusMessage(`ノート「${note.title}」を復元しました。`);
      await Promise.all([loadTree(), loadTrash()]);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "ノートの復元に失敗しました。");
    }
  };

  const handleRestoreFolder = async (folder: TrashedNoteFolder) => {
    setError(null);
    try {
      await api.restoreNoteFolder(folder.id);
      setStatusMessage(`フォルダ「${folder.name}」を復元しました。`);
      await Promise.all([loadTree(), loadTrash()]);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "フォルダの復元に失敗しました。");
    }
  };

  const handlePermanentDeleteNote = async (note: TrashedNote) => {
    if (
      !window.confirm(
        `ノート「${note.title}」を完全に削除しますか？この操作は取り消せません。`,
      )
    )
      return;
    setError(null);
    try {
      await api.permanentlyDeleteNote(note.id);
      setStatusMessage(`ノート「${note.title}」を完全に削除しました。`);
      await loadTrash();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "ノートの完全削除に失敗しました。");
    }
  };

  const handlePermanentDeleteFolder = async (folder: TrashedNoteFolder) => {
    if (
      !window.confirm(
        `フォルダ「${folder.name}」と配下のゴミ箱項目を完全に削除しますか？この操作は取り消せません。`,
      )
    )
      return;
    setError(null);
    try {
      await api.permanentlyDeleteNoteFolder(folder.id);
      setStatusMessage(`フォルダ「${folder.name}」を完全に削除しました。`);
      await loadTrash();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "フォルダの完全削除に失敗しました。");
    }
  };

  const handlePurgeSelectedTrash = async () => {
    const folderIds = Array.from(selectedTrashFolderIds);
    const noteIds = Array.from(selectedTrashNoteIds);
    const totalSelected = folderIds.length + noteIds.length;
    if (totalSelected === 0) return;
    if (
      !window.confirm(
        `選択した ${totalSelected} 件の項目を完全に削除しますか？この操作は取り消せません。`,
      )
    )
      return;
    setError(null);
    try {
      const res = await api.purgeNoteTrash({ note_ids: noteIds, folder_ids: folderIds });
      setSelectedTrashFolderIds(new Set());
      setSelectedTrashNoteIds(new Set());
      setStatusMessage(
        `フォルダ ${res.deleted_folders} 件・ノート ${res.deleted_notes} 件を完全に削除しました。`,
      );
      await loadTrash();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "選択項目の完全削除に失敗しました。");
    }
  };

  const totalTrashCount = trashedFolders.length + trashedNotes.length;
  const totalSelectedTrashCount = selectedTrashFolderIds.size + selectedTrashNoteIds.size;

  const toggleSelectAllNoteTrash = () => {
    if (totalTrashCount > 0 && totalSelectedTrashCount === totalTrashCount) {
      setSelectedTrashFolderIds(new Set());
      setSelectedTrashNoteIds(new Set());
    } else {
      setSelectedTrashFolderIds(new Set(trashedFolders.map((f) => f.id)));
      setSelectedTrashNoteIds(new Set(trashedNotes.map((n) => n.id)));
    }
  };

  const renderNoteRow = (note: NoteSummary, depth: number) => {
    const isSelected = selectedNoteId === note.id && mode !== "create";
    const isDragging = draggingItem?.kind === "note" && draggingItem.id === note.id;
    return (
      <li key={`note-${note.id}`}>
        <div
          draggable={!moving}
          data-note-id={note.id}
          onDragStart={(e) => handleDragStartItem(e, { kind: "note", id: note.id })}
          onDragEnd={handleDragEndItem}
          onDragOver={(e) => {
            if (getActiveDragItem(e)) {
              e.stopPropagation();
            }
          }}
          style={{ paddingLeft: `${depth * 16 + 8}px` }}
          className={`group flex items-center justify-between gap-1 rounded-md py-1.5 pr-2 text-sm transition-colors cursor-grab active:cursor-grabbing ${
            isDragging ? "opacity-40" : ""
          } ${
            isSelected
              ? "bg-blue-50 font-semibold text-blue-700"
              : "text-slate-700 hover:bg-slate-100"
          }`}
        >
          <GripVertical
            className="h-3.5 w-3.5 shrink-0 text-slate-300 group-hover:text-slate-400"
            aria-hidden="true"
          />
          <button
            type="button"
            onClick={() => void loadNote(note.id)}
            className="flex min-w-0 flex-1 items-center gap-1.5 text-left focus-visible:outline-2 focus-visible:outline-blue-600"
          >
            <FileText className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
            <span className="truncate">{note.title}</span>
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              void handleToggleFavorite(note);
            }}
            aria-label={
              note.is_favorite
                ? `${note.title} をお気に入りから解除`
                : `${note.title} をお気に入りに追加`
            }
            aria-pressed={Boolean(note.is_favorite)}
            title={note.is_favorite ? "お気に入りから解除" : "お気に入りに追加"}
            className={`rounded p-1 transition-opacity ${
              note.is_favorite
                ? "text-amber-500 hover:bg-amber-50"
                : "opacity-0 group-hover:opacity-100 focus:opacity-100 text-slate-400 hover:bg-amber-50 hover:text-amber-500"
            }`}
          >
            <Star
              className={`h-3.5 w-3.5 ${note.is_favorite ? "fill-amber-400" : ""}`}
              aria-hidden="true"
            />
          </button>
          <button
            type="button"
            onClick={() => void handleDeleteNote(note.id, note.title)}
            aria-label={`${note.title} を削除`}
            title="ノートを削除"
            className="opacity-0 group-hover:opacity-100 focus:opacity-100 rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </li>
    );
  };

  const renderFolderNode = (node: NoteFolderTreeNode, depth: number) => {
    const isCollapsed = !expanded.has(node.folder.id) && !keyword.trim();
    const isDragging = draggingItem?.kind === "folder" && draggingItem.id === node.folder.id;
    const isDropTarget = dropTarget?.kind === "folder" && dropTarget.id === node.folder.id;
    return (
      <li key={`folder-${node.folder.id}`}>
        <div
          draggable={!moving}
          data-folder-id={node.folder.id}
          onDragStart={(e) => handleDragStartItem(e, { kind: "folder", id: node.folder.id })}
          onDragEnd={handleDragEndItem}
          onDragOver={(e) => handleFolderDragOver(e, node.folder.id)}
          onDragLeave={(e) => handleFolderDragLeave(e, node.folder.id)}
          onDrop={(e) => handleFolderDrop(e, node.folder.id)}
          style={{ paddingLeft: `${depth * 16 + 4}px` }}
          className={`group flex items-center justify-between gap-1 rounded-md py-1.5 pr-1 text-sm text-slate-800 transition-colors cursor-grab active:cursor-grabbing ${
            isDragging ? "opacity-40" : ""
          } ${
            isDropTarget
              ? "bg-blue-100 ring-2 ring-inset ring-blue-500 text-blue-900"
              : "hover:bg-slate-100"
          }`}
        >
          <GripVertical
            className="h-3.5 w-3.5 shrink-0 text-slate-300 group-hover:text-slate-400"
            aria-hidden="true"
          />
          <button
            type="button"
            onClick={() => toggleExpand(node.folder.id)}
            className="flex min-w-0 flex-1 items-center gap-1 text-left font-medium focus-visible:outline-2 focus-visible:outline-blue-600"
          >
            {isCollapsed ? (
              <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
            )}
            {isCollapsed ? (
              <Folder className="h-4 w-4 shrink-0 text-amber-500" aria-hidden="true" />
            ) : (
              <FolderOpen className="h-4 w-4 shrink-0 text-amber-500" aria-hidden="true" />
            )}
            <span className="truncate">{node.folder.name}</span>
          </button>
          <div className="flex shrink-0 items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100">
            <button
              type="button"
              onClick={() => startCreateNote(node.folder.id)}
              aria-label={`${node.folder.name} にノートを追加`}
              title="このフォルダにノートを追加"
              className="rounded p-1 text-slate-500 hover:bg-white hover:text-blue-600"
            >
              <FilePlus className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => openCreateFolderModal(node.folder.id, node.folder.name)}
              aria-label={`${node.folder.name} にサブフォルダを追加`}
              title="サブフォルダを追加"
              className="rounded p-1 text-slate-500 hover:bg-white hover:text-amber-600"
            >
              <FolderPlus className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => openEditFolderModal(node.folder)}
              aria-label={`${node.folder.name} を編集`}
              title="フォルダ名・親フォルダを編集"
              className="rounded p-1 text-slate-500 hover:bg-white hover:text-slate-900"
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => void handleDeleteFolder(node.folder)}
              aria-label={`${node.folder.name} を削除`}
              title="フォルダと配下をすべて削除"
              className="rounded p-1 text-slate-500 hover:bg-red-50 hover:text-red-600"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
        {!isCollapsed && (
          <ul className="space-y-0.5">
            {node.folders.map((child) => renderFolderNode(child, depth + 1))}
            {node.notes.map((note) => renderNoteRow(note, depth + 1))}
          </ul>
        )}
      </li>
    );
  };

  const canDropDraggingItemToRoot = useMemo(
    () => (draggingItem ? canDropOnFolder(draggingItem, null, folders, notes) : false),
    [draggingItem, folders, notes],
  );

  return (
    <div
      className={`space-y-4 ${isResizing ? "select-none cursor-col-resize" : ""} ${
        draggingItem ? "select-none" : ""
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">ノート</h1>
          <p className="text-sm text-slate-500">
            Markdown・Mermaid 対応のメモを階層フォルダで整理できます。ツリー内のフォルダやノートはドラッグ＆ドロップで階層移動できます。
          </p>
        </div>
        {activeTab === "notes" && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => openCreateFolderModal(null, null)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <FolderPlus className="h-4 w-4 text-amber-600" aria-hidden="true" />
              フォルダ作成
            </button>
            <button
              type="button"
              onClick={() => startCreateNote(null)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-medium text-white shadow-xs hover:bg-blue-700"
            >
              <FilePlus className="h-4 w-4" aria-hidden="true" />
              ノート作成
            </button>
          </div>
        )}
      </div>

      {/* Tabs: Notes / Trash */}
      <div
        role="tablist"
        aria-label="ノート表示切替"
        className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xs"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "notes"}
          onClick={() => setActiveTab("notes")}
          className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
            activeTab === "notes"
              ? "bg-slate-900 text-white shadow-2xs"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <span>ノート一覧</span>
          <span
            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
              activeTab === "notes" ? "bg-white/20 text-white" : "bg-slate-100 text-slate-700"
            }`}
          >
            {notes.length}
          </span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "trash"}
          onClick={() => {
            setActiveTab("trash");
            void loadTrash();
          }}
          className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
            activeTab === "trash"
              ? "bg-rose-600 text-white shadow-2xs"
              : "text-slate-600 hover:bg-rose-50 hover:text-rose-700"
          }`}
        >
          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          <span>ゴミ箱</span>
          <span
            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
              activeTab === "trash" ? "bg-white/20 text-white" : "bg-rose-50 text-rose-700"
            }`}
          >
            {totalTrashCount}
          </span>
        </button>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {statusMessage && !error && (
        <div
          role="status"
          className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800"
        >
          <span>{statusMessage}</span>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            aria-label="通知を閉じる"
            className="rounded p-0.5 text-emerald-600 hover:bg-emerald-100"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Knowledge Action Candidates for Notes */}
      {noteCandidates.length > 0 && (
        <section
          aria-label="ノート登録候補"
          className="rounded-xl border border-purple-200 bg-purple-50/50 p-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Inbox className="h-4 w-4 text-purple-600" aria-hidden="true" />
              <h2 className="text-sm font-bold text-slate-900">
                ノート登録候補（振り返り Knowledge Action: {noteCandidates.length} 件）
              </h2>
              <span className="text-xs text-slate-500">
                手動でノートへ反映後、「反映済みにする」を押すと候補から非表示になります
              </span>
            </div>
            <button
              type="button"
              onClick={() => setShowCandidates((prev) => !prev)}
              className="text-xs font-medium text-purple-700 hover:underline"
            >
              {showCandidates ? "折りたたむ" : "展開する"}
            </button>
          </div>

          {showCandidates && (
            <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 lg:grid-cols-3">
              {noteCandidates.map((cand) => (
                <article
                  key={cand.id}
                  className="rounded-lg border border-purple-200 bg-white p-3 space-y-2 shadow-2xs"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-slate-500">
                      {cand.task_id && cand.task_title ? (
                        <Link
                          to={`/ledgers?tab=retrospectives&taskId=${cand.task_id}`}
                          className="truncate text-purple-700 hover:underline"
                        >
                          タスク: {cand.task_title}
                        </Link>
                      ) : (
                        <span className="truncate">{cand.retrospective_title}</span>
                      )}
                    </div>
                    <h3 className="text-sm font-semibold text-slate-900">{cand.title}</h3>
                  </div>

                  {cand.description.trim() && (
                    <div className="max-h-28 overflow-y-auto rounded bg-slate-50 px-2.5 py-1.5 text-xs">
                      <MarkdownView content={cand.description} />
                    </div>
                  )}

                  <div className="flex justify-end pt-1">
                    <button
                      type="button"
                      onClick={() => void handleMarkCandidateReflected(cand)}
                      className="inline-flex items-center gap-1 rounded-md bg-purple-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-purple-700"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      反映済みにする
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Trash Workspace OR Split Pane Workspace */}
      {activeTab === "trash" ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs text-amber-900">
            <span>
              ゴミ箱のフォルダ・ノートは削除から <strong>{TRASH_RETENTION_DAYS} 日</strong>{" "}
              経過すると自動的に完全削除されます。手動で選択して完全に削除することもできます。
            </span>
            <div className="flex items-center gap-2">
              {totalTrashCount > 0 && (
                <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={totalTrashCount > 0 && totalSelectedTrashCount === totalTrashCount}
                    onChange={toggleSelectAllNoteTrash}
                    aria-label="ゴミ箱の項目をすべて選択"
                    className="rounded border-slate-300"
                  />
                  すべて選択
                </label>
              )}
              <button
                type="button"
                disabled={totalSelectedTrashCount === 0}
                onClick={() => void handlePurgeSelectedTrash()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-rose-700 disabled:opacity-40"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                選択項目を完全に削除 ({totalSelectedTrashCount})
              </button>
            </div>
          </div>

          {loadingTrash ? (
            <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-400">
              読み込み中...
            </div>
          ) : totalTrashCount === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-400">
              ゴミ箱にノートやフォルダはありません。
            </div>
          ) : (
            <div className="space-y-4">
              {trashedFolders.length > 0 && (
                <section
                  aria-label="ゴミ箱のフォルダ"
                  className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden"
                >
                  <header className="border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-semibold text-slate-700">
                    フォルダ ({trashedFolders.length} 件)
                  </header>
                  <ul className="divide-y divide-slate-100">
                    {trashedFolders.map((folder) => {
                      const remainingDays = getRemainingTrashDays(folder.expires_at);
                      return (
                        <li
                          key={folder.id}
                          className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm hover:bg-slate-50/70"
                        >
                          <div className="flex items-start gap-3 min-w-0 flex-1">
                            <input
                              type="checkbox"
                              checked={selectedTrashFolderIds.has(folder.id)}
                              onChange={() =>
                                setSelectedTrashFolderIds((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(folder.id)) next.delete(folder.id);
                                  else next.add(folder.id);
                                  return next;
                                })
                              }
                              aria-label={`フォルダ ${folder.name} を選択`}
                              className="mt-1 rounded border-slate-300"
                            />
                            <Folder
                              className="mt-0.5 h-4 w-4 shrink-0 text-amber-500"
                              aria-hidden="true"
                            />
                            <div className="min-w-0">
                              <div className="font-medium text-slate-900 truncate">
                                {folder.name}
                              </div>
                              <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-500">
                                {folder.folder_path && <span>元の場所: {folder.folder_path}</span>}
                                <span>削除日時: {formatTrashDateTime(folder.deleted_at)}</span>
                                <span className="font-medium text-amber-700">
                                  あと {remainingDays} 日で自動削除
                                </span>
                              </div>
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => void handleRestoreFolder(folder)}
                              className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-100"
                            >
                              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                              復元
                            </button>
                            <button
                              type="button"
                              onClick={() => void handlePermanentDeleteFolder(folder)}
                              className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-100"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              完全に削除
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              )}

              {trashedNotes.length > 0 && (
                <section
                  aria-label="ゴミ箱のノート"
                  className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden"
                >
                  <header className="border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-semibold text-slate-700">
                    ノート ({trashedNotes.length} 件)
                  </header>
                  <ul className="divide-y divide-slate-100">
                    {trashedNotes.map((note) => {
                      const remainingDays = getRemainingTrashDays(note.expires_at);
                      return (
                        <li
                          key={note.id}
                          className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm hover:bg-slate-50/70"
                        >
                          <div className="flex items-start gap-3 min-w-0 flex-1">
                            <input
                              type="checkbox"
                              checked={selectedTrashNoteIds.has(note.id)}
                              onChange={() =>
                                setSelectedTrashNoteIds((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(note.id)) next.delete(note.id);
                                  else next.add(note.id);
                                  return next;
                                })
                              }
                              aria-label={`ノート ${note.title} を選択`}
                              className="mt-1 rounded border-slate-300"
                            />
                            <FileText
                              className="mt-0.5 h-4 w-4 shrink-0 text-slate-400"
                              aria-hidden="true"
                            />
                            <div className="min-w-0">
                              <div className="font-medium text-slate-900 truncate">
                                {note.title}
                              </div>
                              {note.content_preview && (
                                <p className="mt-0.5 truncate text-xs text-slate-500">
                                  {note.content_preview}
                                </p>
                              )}
                              <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-500">
                                <span>
                                  元の場所: {note.folder_path ? note.folder_path : "トップ直下"}
                                </span>
                                <span>削除日時: {formatTrashDateTime(note.deleted_at)}</span>
                                <span className="font-medium text-amber-700">
                                  あと {remainingDays} 日で自動削除
                                </span>
                              </div>
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => void handleRestoreNote(note)}
                              className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-100"
                            >
                              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                              復元
                            </button>
                            <button
                              type="button"
                              onClick={() => void handlePermanentDeleteNote(note)}
                              className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-100"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              完全に削除
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              )}
            </div>
          )}
        </div>
      ) : (
        <div
          ref={containerRef}
          style={
            paneHeight !== null
              ? ({ ["--notes-pane-h" as string]: `${paneHeight}px` })
              : undefined
          }
          className="flex min-h-[360px] flex-col overflow-clip rounded-xl border border-slate-200 bg-white shadow-xs md:h-[var(--notes-pane-h,calc(100vh-220px))] md:flex-row"
        >
        {/* Left Pane: Folder & Note Tree */}
        <aside
          aria-label="ノートフォルダツリー"
          style={{ ["--sidebar-w" as string]: `${sidebarWidth}px` }}
          className="flex min-h-0 w-full shrink-0 flex-col border-b border-slate-200 bg-slate-50/70 md:w-[var(--sidebar-w)] md:border-b-0"
        >
          <div className="border-b border-slate-200 p-3 space-y-2">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-2.5 top-2 h-4 w-4 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="text"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder="ノート・フォルダを検索..."
                aria-label="ノート・フォルダを検索"
                className="w-full rounded-lg border border-slate-300 bg-white pl-8 pr-7 py-1.5 text-xs focus:border-blue-500 focus:outline-none"
              />
              {keyword && (
                <button
                  type="button"
                  onClick={() => setKeyword("")}
                  aria-label="検索をクリア"
                  className="absolute right-2 top-2 text-slate-400 hover:text-slate-600"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
            <div className="flex items-center justify-between gap-2 pt-0.5">
              <span className="text-[11px] font-medium text-slate-600">
                フォルダ全開き / 全閉じ
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={allFoldersExpanded}
                aria-label="フォルダをすべて展開または折りたたむ"
                disabled={!hasFolders}
                onClick={handleToggleExpandAll}
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed disabled:opacity-40 ${
                  allFoldersExpanded ? "bg-blue-600" : "bg-slate-300"
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
                    allFoldersExpanded ? "translate-x-[20px]" : "translate-x-[2px]"
                  }`}
                />
              </button>
            </div>
          </div>

          <div
            onDragOver={handleRootDragOver}
            onDragLeave={handleRootDragLeave}
            onDrop={handleRootDrop}
            className={`flex-1 overflow-y-auto p-2 transition-colors ${
              dropTarget?.kind === "root" ? "bg-blue-50/70 ring-2 ring-inset ring-blue-400" : ""
            }`}
          >
            {canDropDraggingItemToRoot && (
              <div
                data-drop-root="true"
                onDragOver={handleRootDragOver}
                onDragLeave={handleRootDragLeave}
                onDrop={handleRootDrop}
                className={`mb-2 rounded-lg border-2 border-dashed px-3 py-2 text-center text-xs font-medium transition-colors ${
                  dropTarget?.kind === "root"
                    ? "border-blue-500 bg-blue-100 text-blue-800"
                    : "border-slate-300 bg-white text-slate-500"
                }`}
              >
                ここにドロップしてトップ直下へ移動
              </div>
            )}
            {loadingTree ? (
              <p className="p-4 text-center text-xs text-slate-400">読み込み中...</p>
            ) : tree.folders.length === 0 && tree.notes.length === 0 ? (
              <div className="p-4 text-center text-xs text-slate-400 space-y-2">
                <p>ノートやフォルダはまだありません。</p>
                <p>上部のボタンから作成できます。</p>
              </div>
            ) : (
              <ul className="space-y-0.5">
                {/* Virtual Favorites Folder (top of tree, sibling of top-level folders) */}
                <li
                  data-favorites-folder="true"
                  className="mb-1.5 border-b border-slate-200/80 pb-1.5"
                >
                  <div className="flex items-center justify-between gap-1 rounded-md py-1.5 pl-1 pr-2 text-sm text-slate-800 transition-colors hover:bg-slate-100">
                    <button
                      type="button"
                      onClick={() => setFavoritesExpanded((prev) => !prev)}
                      aria-expanded={favoritesExpanded || Boolean(keyword.trim())}
                      className="flex min-w-0 flex-1 items-center gap-1 text-left font-medium focus-visible:outline-2 focus-visible:outline-blue-600"
                    >
                      <Star
                        className="h-3.5 w-3.5 shrink-0 fill-amber-400 text-amber-500"
                        aria-hidden="true"
                      />
                      {!favoritesExpanded && !keyword.trim() ? (
                        <ChevronRight
                          className="h-4 w-4 shrink-0 text-slate-400"
                          aria-hidden="true"
                        />
                      ) : (
                        <ChevronDown
                          className="h-4 w-4 shrink-0 text-slate-400"
                          aria-hidden="true"
                        />
                      )}
                      <span className="truncate">お気に入り</span>
                      <span className="ml-auto shrink-0 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                        {favoriteNotes.length}
                      </span>
                    </button>
                  </div>
                  {(favoritesExpanded || Boolean(keyword.trim())) && (
                    <ul className="space-y-0.5" aria-label="お気に入りノート一覧">
                      {favoriteNotes.length === 0 ? (
                        <li className="py-1 pl-7 pr-2 text-xs text-slate-400">
                          お気に入りのノートはありません
                        </li>
                      ) : (
                        favoriteNotes.map((note) => {
                          const isSelected = selectedNoteId === note.id && mode !== "create";
                          return (
                            <li key={`fav-note-${note.id}`} data-favorite-note-id={note.id}>
                              <div
                                style={{ paddingLeft: "24px" }}
                                className={`group flex items-center justify-between gap-1 rounded-md py-1.5 pr-2 text-sm transition-colors ${
                                  isSelected
                                    ? "bg-blue-50 font-semibold text-blue-700"
                                    : "text-slate-700 hover:bg-slate-100"
                                }`}
                              >
                                <button
                                  type="button"
                                  onClick={() => void loadNote(note.id)}
                                  className="flex min-w-0 flex-1 items-center gap-1.5 text-left focus-visible:outline-2 focus-visible:outline-blue-600"
                                >
                                  <FileText
                                    className="h-4 w-4 shrink-0 text-amber-500"
                                    aria-hidden="true"
                                  />
                                  <span className="truncate">{note.title}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void handleToggleFavorite(note);
                                  }}
                                  aria-label={`${note.title} をお気に入りから解除`}
                                  title="お気に入りから解除"
                                  className="opacity-0 group-hover:opacity-100 focus:opacity-100 rounded p-1 text-amber-500 hover:bg-amber-50"
                                >
                                  <Star className="h-3.5 w-3.5 fill-amber-400" aria-hidden="true" />
                                </button>
                              </div>
                            </li>
                          );
                        })
                      )}
                    </ul>
                  )}
                </li>
                {tree.folders.map((node) => renderFolderNode(node, 0))}
                {tree.notes.map((note) => renderNoteRow(note, 0))}
              </ul>
            )}
          </div>
        </aside>

        {/* Draggable Resizer Handle (Desktop) */}
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="ツリーと本文の境界をリサイズ"
          aria-valuemin={MIN_SIDEBAR_WIDTH}
          aria-valuemax={MAX_SIDEBAR_WIDTH}
          aria-valuenow={sidebarWidth}
          tabIndex={0}
          onMouseDown={() => setIsResizing(true)}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft") {
              e.preventDefault();
              setSidebarWidth((w) => clampSidebarWidth(w - 20));
            } else if (e.key === "ArrowRight") {
              e.preventDefault();
              setSidebarWidth((w) => clampSidebarWidth(w + 20));
            }
          }}
          className="hidden w-1.5 shrink-0 cursor-col-resize bg-slate-200 transition-colors hover:bg-blue-400 focus-visible:bg-blue-500 focus-visible:outline-none md:block"
        />

        {/* Right Pane: Viewer / Editor */}
        <section className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto bg-white p-5">
          {mode === "create" || mode === "edit" ? (
            <form onSubmit={handleSaveNote} className="flex flex-1 flex-col space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
                <h2 className="text-lg font-bold text-slate-900">
                  {mode === "create" ? "新規ノート作成" : "ノートを編集"}
                </h2>
                <div className="flex flex-wrap items-center gap-2">
                  {mode === "edit" && selectedNote && (
                    <button
                      type="button"
                      onClick={() => {
                        const isDirty =
                          draftTitle !== selectedNote.title ||
                          draftContent !== selectedNote.content ||
                          draftFolderId !==
                            (selectedNote.folder_id !== null ? String(selectedNote.folder_id) : "");
                        if (
                          isDirty &&
                          !window.confirm(
                            "未保存の変更があります。保存済みの内容を別ウィンドウで開きますか？",
                          )
                        ) {
                          return;
                        }
                        openNotePopout(selectedNote.id, "edit");
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                      title="広い別ウィンドウで編集する"
                    >
                      <ExternalLink className="h-4 w-4" aria-hidden="true" />
                      別ウィンドウで編集
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setMode("view")}
                    className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                  >
                    キャンセル
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                  >
                    <Save className="h-4 w-4" aria-hidden="true" />
                    {saving ? "保存中..." : "保存"}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">表題 *</label>
                  <input
                    type="text"
                    required
                    value={draftTitle}
                    onChange={(e) => setDraftTitle(e.target.value)}
                    placeholder="例: 設計メモ / 議事録"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    格納フォルダ
                  </label>
                  <select
                    value={draftFolderId}
                    onChange={(e) => setDraftFolderId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="">なし（トップ直下）</option>
                    {folderOptions.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <label className="inline-flex w-fit cursor-pointer items-center gap-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={draftIsFavorite}
                  onChange={(e) => setDraftIsFavorite(e.target.checked)}
                  className="rounded border-slate-300 text-amber-500 focus:ring-amber-500"
                />
                <Star
                  className={`h-3.5 w-3.5 ${
                    draftIsFavorite ? "fill-amber-400 text-amber-500" : "text-slate-400"
                  }`}
                  aria-hidden="true"
                />
                <span>お気に入りに追加</span>
              </label>

              <div className="flex flex-1 flex-col gap-4 lg:flex-row lg:items-start">
                <div className="min-w-0 flex-1">
                  <MarkdownEditor
                    label="内容（Markdown / Mermaid 対応）"
                    headerAction={
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          aria-pressed={activeHelpTab === "shortcuts"}
                          onClick={() =>
                            setActiveHelpTab((prev) => (prev === "shortcuts" ? null : "shortcuts"))
                          }
                          className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 ${
                            activeHelpTab === "shortcuts"
                              ? "border-blue-300 bg-blue-50 text-blue-700"
                              : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                          }`}
                        >
                          <Keyboard className="h-3.5 w-3.5" aria-hidden="true" />
                          ショートカット
                        </button>
                        <button
                          type="button"
                          aria-pressed={activeHelpTab === "syntax"}
                          onClick={() =>
                            setActiveHelpTab((prev) => (prev === "syntax" ? null : "syntax"))
                          }
                          className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 ${
                            activeHelpTab === "syntax"
                              ? "border-blue-300 bg-blue-50 text-blue-700"
                              : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                          }`}
                        >
                          <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                          記法ヘルプ
                        </button>
                      </div>
                    }
                    value={draftContent}
                    onChange={setDraftContent}
                    rows={20}
                    textareaClassName="min-h-[300px] resize-y"
                    previewClassName="min-h-[300px]"
                  />
                </div>
                {activeHelpTab && (
                  <MarkdownHelpPanel
                    activeTab={activeHelpTab}
                    onSelectTab={setActiveHelpTab}
                    onClose={() => setActiveHelpTab(null)}
                  />
                )}
              </div>
            </form>
          ) : loadingNote ? (
            <div className="flex flex-1 items-center justify-center text-sm text-slate-400">
              読み込み中...
            </div>
          ) : selectedNote ? (
            <div className="flex flex-1 flex-col space-y-4">
              <header className="space-y-2 border-b border-slate-200 pb-4">
                {selectedNote.ancestors.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                    {selectedNote.ancestors.map((anc, idx) => (
                      <span key={anc.id} className="inline-flex items-center gap-1.5">
                        {idx > 0 && <span>/</span>}
                        <span className="inline-flex items-center gap-1">
                          <Folder className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
                          {anc.name}
                        </span>
                      </span>
                    ))}
                  </div>
                )}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-xl font-bold text-slate-900 break-words">
                    {selectedNote.title}
                  </h2>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      aria-pressed={Boolean(selectedNote.is_favorite)}
                      onClick={() => void handleToggleFavorite(selectedNote)}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                        selectedNote.is_favorite
                          ? "border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100"
                          : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      <Star
                        className={`h-3.5 w-3.5 ${
                          selectedNote.is_favorite ? "fill-amber-400 text-amber-500" : "text-slate-400"
                        }`}
                        aria-hidden="true"
                      />
                      {selectedNote.is_favorite ? "お気に入り済み" : "お気に入り"}
                    </button>
                    <button
                      type="button"
                      disabled={!hasTocHeadings}
                      aria-pressed={effectiveShowToc}
                      onClick={() => setShowToc((prev) => !prev)}
                      title={
                        hasTocHeadings
                          ? effectiveShowToc
                            ? "目次を非表示にする"
                            : "目次を表示する"
                          : "見出しがないため目次は自動でオフになっています"
                      }
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                        effectiveShowToc
                          ? "border-blue-300 bg-blue-50 text-blue-700"
                          : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      <List className="h-3.5 w-3.5" aria-hidden="true" />
                      目次
                    </button>
                    <button
                      type="button"
                      onClick={() => openNotePopout(selectedNote.id, "view")}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      title="別ウィンドウで大きく表示する"
                    >
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      別ウィンドウ
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowHistoryModal(true)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <History className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
                      履歴 ({selectedNote.version_count ?? 0})
                    </button>
                    <button
                      type="button"
                      onClick={startEditNote}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      編集
                    </button>
                    <a
                      href={api.getNoteDownloadUrl(selectedNote.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      Markdown ダウンロード
                    </a>
                    <button
                      type="button"
                      onClick={() => void handleDeleteNote(selectedNote.id, selectedNote.title)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      削除
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                  <span>最終更新: {formatJstDateTime(selectedNote.updated_at)}</span>
                </div>
              </header>

              <div className="flex-1">
                <MarkdownView
                  content={selectedNote.content}
                  showToc={effectiveShowToc}
                  emptyMessage="ノートの内容はまだ記述されていません。「編集」から記述できます。"
                />
              </div>
            </div>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center text-center text-slate-400 space-y-3 py-12">
              <FileText className="h-10 w-10 text-slate-300" aria-hidden="true" />
              <p className="text-sm text-slate-500">
                左側のツリーからノートを選択するか、新しくノートを作成してください。
              </p>
              <button
                type="button"
                onClick={() => startCreateNote(null)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
              >
                <FilePlus className="h-4 w-4" aria-hidden="true" />
                新規ノートを作成
              </button>
            </div>
          )}
        </section>
      </div>
      )}

      {/* Note Version History Modal */}

      {showHistoryModal && selectedNote && (
        <NoteVersionHistoryModal
          note={selectedNote}
          onClose={() => setShowHistoryModal(false)}
          onRestored={async (restored, versionNumber) => {
            setSelectedNote(restored);
            setSelectedNoteId(restored.id);
            setMode("view");
            setStatusMessage(`バージョン v${versionNumber} の内容に復元しました。`);
            await loadTree();
          }}
        />
      )}

      {folderModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={folderModal.kind === "create" ? "フォルダ作成" : "フォルダ編集"}
        >
          <form
            onSubmit={handleSubmitFolderModal}
            className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl space-y-4"
          >
            <h2 className="text-lg font-bold text-slate-900">
              {folderModal.kind === "create" ? "フォルダ作成" : "フォルダの編集"}
            </h2>
            {folderModal.kind === "create" && folderModal.parentName && (
              <p className="text-xs text-slate-500">
                作成先: <span className="font-semibold text-slate-700">{folderModal.parentName}</span>
              </p>
            )}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                フォルダ名 *
              </label>
              <input
                type="text"
                required
                autoFocus
                value={folderNameInput}
                onChange={(e) => setFolderNameInput(e.target.value)}
                placeholder="例: 設計メモ"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
              />
            </div>
            {folderModal.kind === "edit" && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  親フォルダ
                </label>
                <select
                  aria-label="親フォルダ"
                  value={folderParentInput}
                  onChange={(e) => setFolderParentInput(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                >
                  <option value="">なし（トップ直下）</option>
                  {editableParentOptions.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setFolderModal(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                キャンセル
              </button>
              <button
                type="submit"
                className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
              >
                {folderModal.kind === "create" ? "作成" : "保存"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
