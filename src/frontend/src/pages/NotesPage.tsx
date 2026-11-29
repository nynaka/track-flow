import {
  ChevronDown,
  ChevronRight,
  Download,
  FilePlus,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  Pencil,
  Save,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api, ApiError } from "../api/client";
import { MarkdownEditor } from "../components/MarkdownEditor";
import { MarkdownView } from "../components/MarkdownView";
import type { NoteDetail, NoteFolder, NoteSummary } from "../types/api";
import {
  DEFAULT_SIDEBAR_WIDTH,
  MAX_SIDEBAR_WIDTH,
  MIN_SIDEBAR_WIDTH,
  type NoteFolderTreeNode,
  buildNoteTree,
  clampSidebarWidth,
  countFolderDescendants,
  filterNoteTree,
} from "../utils/noteTree";

const SIDEBAR_WIDTH_STORAGE_KEY = "track_flow_notes_sidebar_width";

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
  const [collapsed, setCollapsed] = useState<Set<number>>(new Set());

  // Selected note & editor state
  const [selectedNoteId, setSelectedNoteId] = useState<number | null>(null);
  const [selectedNote, setSelectedNote] = useState<NoteDetail | null>(null);
  const [loadingNote, setLoadingNote] = useState(false);
  const [mode, setMode] = useState<"view" | "edit" | "create">("view");
  const [draftTitle, setDraftTitle] = useState("");
  const [draftContent, setDraftContent] = useState("");
  const [draftFolderId, setDraftFolderId] = useState<string>("");
  const [saving, setSaving] = useState(false);

  // Folder modal (create or rename)
  const [folderModal, setFolderModal] = useState<
    | { kind: "create"; parentId: number | null; parentName: string | null }
    | { kind: "rename"; folder: NoteFolder }
    | null
  >(null);
  const [folderNameInput, setFolderNameInput] = useState("");

  // Resizable split pane state
  const [sidebarWidth, setSidebarWidth] = useState<number>(loadInitialSidebarWidth);
  const [isResizing, setIsResizing] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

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

  const filtered = useMemo(
    () => filterNoteTree(folders, notes, keyword),
    [folders, notes, keyword],
  );
  const tree = useMemo(
    () => buildNoteTree(filtered.folders, filtered.notes),
    [filtered.folders, filtered.notes],
  );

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

  const toggleCollapse = (folderId: number) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(folderId)) next.delete(folderId);
      else next.add(folderId);
      return next;
    });
  };

  const startCreateNote = (folderId: number | null) => {
    setError(null);
    setDraftTitle("");
    setDraftContent("");
    setDraftFolderId(folderId !== null ? String(folderId) : "");
    setMode("create");
    if (folderId !== null) {
      setCollapsed((prev) => {
        const next = new Set(prev);
        next.delete(folderId);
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
    if (!window.confirm(`ノート「${title}」を削除しますか？`)) return;
    setError(null);
    try {
      await api.deleteNote(noteId);
      await loadTree();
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
    setFolderModal({ kind: "create", parentId, parentName });
  };

  const openRenameFolderModal = (folder: NoteFolder) => {
    setFolderNameInput(folder.name);
    setFolderModal({ kind: "rename", folder });
  };

  const handleSubmitFolderModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!folderModal || !folderNameInput.trim()) return;
    setError(null);
    try {
      if (folderModal.kind === "create") {
        await api.createNoteFolder({
          name: folderNameInput.trim(),
          parent_id: folderModal.parentId,
        });
        if (folderModal.parentId !== null) {
          setCollapsed((prev) => {
            const next = new Set(prev);
            next.delete(folderModal.parentId!);
            return next;
          });
        }
      } else {
        await api.updateNoteFolder(folderModal.folder.id, {
          name: folderNameInput.trim(),
        });
      }
      setFolderModal(null);
      setFolderNameInput("");
      await loadTree();
      if (selectedNoteId !== null) {
        await loadNote(selectedNoteId);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "フォルダの保存に失敗しました。");
    }
  };

  const handleDeleteFolder = async (folder: NoteFolder) => {
    const { folderCount, noteCount } = countFolderDescendants(folder.id, folders, notes);
    const detailText =
      folderCount > 0 || noteCount > 0
        ? `\n配下の子フォルダ ${folderCount} 件・ノート ${noteCount} 件もすべて再帰的に削除されます。`
        : "";
    if (!window.confirm(`フォルダ「${folder.name}」を削除しますか？${detailText}`)) return;

    setError(null);
    try {
      await api.deleteNoteFolder(folder.id);
      const data = await api.getNoteTree();
      setFolders(data.folders);
      setNotes(data.notes);
      if (selectedNoteId !== null && !data.notes.some((n) => n.id === selectedNoteId)) {
        setSelectedNoteId(null);
        setSelectedNote(null);
        setMode("view");
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "フォルダの削除に失敗しました。");
    }
  };

  const renderNoteRow = (note: NoteSummary, depth: number) => {
    const isSelected = selectedNoteId === note.id && mode !== "create";
    return (
      <li key={`note-${note.id}`}>
        <div
          style={{ paddingLeft: `${depth * 16 + 8}px` }}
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
            <FileText className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
            <span className="truncate">{note.title}</span>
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
    const isCollapsed = collapsed.has(node.folder.id) && !keyword.trim();
    return (
      <li key={`folder-${node.folder.id}`}>
        <div
          style={{ paddingLeft: `${depth * 16 + 4}px` }}
          className="group flex items-center justify-between gap-1 rounded-md py-1.5 pr-1 text-sm text-slate-800 hover:bg-slate-100"
        >
          <button
            type="button"
            onClick={() => toggleCollapse(node.folder.id)}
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
              onClick={() => openRenameFolderModal(node.folder)}
              aria-label={`${node.folder.name} の名前を変更`}
              title="フォルダ名を変更"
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

  return (
    <div className={`space-y-4 ${isResizing ? "select-none cursor-col-resize" : ""}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">ノート</h1>
          <p className="text-sm text-slate-500">
            Markdown・Mermaid 対応のメモを階層フォルダで整理できます。境界をドラッグして表示幅を調整できます。
          </p>
        </div>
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
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* Split Pane Workspace */}
      <div
        ref={containerRef}
        className="flex min-h-[580px] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs md:flex-row"
      >
        {/* Left Pane: Folder & Note Tree */}
        <aside
          aria-label="ノートフォルダツリー"
          style={{ ["--sidebar-w" as string]: `${sidebarWidth}px` }}
          className="flex w-full shrink-0 flex-col border-b border-slate-200 bg-slate-50/70 md:w-[var(--sidebar-w)] md:border-b-0"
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
          </div>

          <div className="flex-1 overflow-y-auto p-2">
            {loadingTree ? (
              <p className="p-4 text-center text-xs text-slate-400">読み込み中...</p>
            ) : tree.folders.length === 0 && tree.notes.length === 0 ? (
              <div className="p-4 text-center text-xs text-slate-400 space-y-2">
                <p>ノートやフォルダはまだありません。</p>
                <p>上部のボタンから作成できます。</p>
              </div>
            ) : (
              <ul className="space-y-0.5">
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
        <section className="flex min-w-0 flex-1 flex-col bg-white p-5">
          {mode === "create" || mode === "edit" ? (
            <form onSubmit={handleSaveNote} className="flex flex-1 flex-col space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
                <h2 className="text-lg font-bold text-slate-900">
                  {mode === "create" ? "新規ノート作成" : "ノートを編集"}
                </h2>
                <div className="flex items-center gap-2">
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

              <div className="flex-1">
                <MarkdownEditor
                  label="内容（Markdown / Mermaid 対応）"
                  value={draftContent}
                  onChange={setDraftContent}
                  rows={15}
                />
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
              </header>

              <div className="flex-1 overflow-y-auto">
                <MarkdownView
                  content={selectedNote.content}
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

      {/* Folder Create / Rename Modal */}
      {folderModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={folderModal.kind === "create" ? "フォルダ作成" : "フォルダ名変更"}
        >
          <form
            onSubmit={handleSubmitFolderModal}
            className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl space-y-4"
          >
            <h2 className="text-lg font-bold text-slate-900">
              {folderModal.kind === "create" ? "フォルダ作成" : "フォルダ名の変更"}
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
                {folderModal.kind === "create" ? "作成" : "変更"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
