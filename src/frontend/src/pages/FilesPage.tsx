import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  GripVertical,
  History,
  Pencil,
  RotateCcw,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api, ApiError } from "../api/client";
import { FileVersionHistoryModal } from "../components/FileVersionHistoryModal";
import { MarkdownEditor } from "../components/MarkdownEditor";
import { MarkdownView } from "../components/MarkdownView";
import type {
  FileFolder,
  StoredFile,
  StoredFileDetail,
  TrashedFile,
  TrashedFileFolder,
} from "../types/api";
import { formatJstDateTime } from "../utils/datetime";
import {
  DEFAULT_FILE_SIDEBAR_WIDTH,
  MAX_FILE_SIDEBAR_WIDTH,
  MIN_FILE_SIDEBAR_WIDTH,
  buildFileFolderSelectOptions,
  buildFileTree,
  canDropOnFileFolder,
  clampFileSidebarWidth,
  collectFileFolderDescendantIds,
  countFileFolderDescendants,
  getFileFolderAncestors,
  type FileFolderTreeNode,
  type FileTreeDragItem,
} from "../utils/fileTree";
import {
  FILE_PAGE_SIZE_OPTIONS,
  buildPageNumbers,
  paginateItems,
  type PageSizeOption,
} from "../utils/pagination";
import {
  TRASH_RETENTION_DAYS,
  formatTrashDateTime,
  getRemainingTrashDays,
} from "../utils/trash";

interface HoverPreviewState {
  file: StoredFile;
  top: number;
  left: number;
}

type FolderScope = "all" | "root" | number;
type DropTarget = { kind: "root" } | { kind: "folder"; id: number } | { kind: "trash" };

const DRAG_MIME = "application/x-track-flow-file-tree";
const FILE_SIDEBAR_WIDTH_STORAGE_KEY = "track_flow_files_sidebar_width";

function loadInitialSidebarWidth(): number {
  try {
    const raw = window.localStorage.getItem(FILE_SIDEBAR_WIDTH_STORAGE_KEY);
    if (!raw) return DEFAULT_FILE_SIDEBAR_WIDTH;
    const parsed = Number(raw);
    return Number.isFinite(parsed)
      ? clampFileSidebarWidth(parsed)
      : DEFAULT_FILE_SIDEBAR_WIDTH;
  } catch {
    return DEFAULT_FILE_SIDEBAR_WIDTH;
  }
}

function serializeDragItem(item: FileTreeDragItem): string {
  return JSON.stringify(item);
}

function parseDragItem(raw: string): FileTreeDragItem | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<FileTreeDragItem>;
    if ((parsed.kind === "file" || parsed.kind === "folder") && typeof parsed.id === "number") {
      return { kind: parsed.kind, id: parsed.id };
    }
  } catch {
    // ignore malformed payload
  }
  return null;
}

export function FilesPage() {
  const [activeTab, setActiveTab] = useState<"files" | "trash">("files");
  const [folders, setFolders] = useState<FileFolder[]>([]);
  const [files, setFiles] = useState<StoredFile[]>([]);
  const [trashedFolders, setTrashedFolders] = useState<TrashedFileFolder[]>([]);
  const [trashedFiles, setTrashedFiles] = useState<TrashedFile[]>([]);
  const [loadingTrash, setLoadingTrash] = useState(false);
  const [selectedTrashFileIds, setSelectedTrashFileIds] = useState<Set<number>>(new Set());
  const [selectedTrashFolderIds, setSelectedTrashFolderIds] = useState<Set<number>>(new Set());

  // Navigation & filter state
  const layoutContainerRef = useRef<HTMLDivElement | null>(null);
  const [sidebarWidth, setSidebarWidth] = useState<number>(loadInitialSidebarWidth);
  const [isResizing, setIsResizing] = useState(false);
  const [selectedScope, setSelectedScope] = useState<FolderScope>("all");
  const [expandedFolderIds, setExpandedFolderIds] = useState<Set<number>>(new Set());
  const [q, setQ] = useState("");
  const [mime, setMime] = useState("");
  const [orphansOnly, setOrphansOnly] = useState(false);
  const [unassignedOnly, setUnassignedOnly] = useState(false);
  const [pageSize, setPageSize] = useState<PageSizeOption>(20);
  const [currentPage, setCurrentPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Force delete modals
  const [forceTarget, setForceTarget] = useState<StoredFile | null>(null);
  const [forceBulkFilesTarget, setForceBulkFilesTarget] = useState<StoredFile[] | null>(null);
  const [forceFolderTarget, setForceFolderTarget] = useState<{
    folder: FileFolder;
    inUseFileCount: number;
    referenceCount: number;
  } | null>(null);

  // Folder create/edit modal
  const [folderModal, setFolderModal] = useState<{
    mode: "create" | "edit";
    folder?: FileFolder;
    parentId: number | null;
  } | null>(null);
  const [folderNameInput, setFolderNameInput] = useState("");
  const [folderParentInput, setFolderParentInput] = useState<string>("");
  const [savingFolder, setSavingFolder] = useState(false);

  // File upload modal
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [uploadFileInput, setUploadFileInput] = useState<File | null>(null);
  const [uploadDescInput, setUploadDescInput] = useState("");
  const [uploadFolderInput, setUploadFolderInput] = useState<string>("");
  const [uploadingFile, setUploadingFile] = useState(false);

  // Drag & drop state
  const [draggingItem, setDraggingItem] = useState<FileTreeDragItem | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);

  // Multi-file selection, context menu & bulk folder move state
  const [selectedFileIds, setSelectedFileIds] = useState<Set<number>>(new Set());
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    targetFileIds: number[];
  } | null>(null);
  const [bulkMoveModalFileIds, setBulkMoveModalFileIds] = useState<number[] | null>(null);
  const [bulkTargetFolderId, setBulkTargetFolderId] = useState<string>("");
  const [bulkMoving, setBulkMoving] = useState(false);

  // Detail modal state
  const [selectedDetail, setSelectedDetail] = useState<StoredFileDetail | null>(null);
  const [versionHistoryFile, setVersionHistoryFile] = useState<StoredFile | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [editDesc, setEditDesc] = useState("");
  const [editFolderId, setEditFolderId] = useState<string>("");
  const [savingDesc, setSavingDesc] = useState(false);
  const [editingRefKey, setEditingRefKey] = useState<string | null>(null);
  const [editingRefDesc, setEditingRefDesc] = useState("");
  const [savingRef, setSavingRef] = useState(false);

  // Hover preview popover state
  const [hoverPreview, setHoverPreview] = useState<HoverPreviewState | null>(null);

  const loadFilesAndFolders = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [fileData, folderData] = await Promise.all([
        api.listFiles({
          q: q || undefined,
          content_type: mime || undefined,
          orphans_only: orphansOnly,
          unassigned_only: unassignedOnly,
        }),
        api.listFileFolders(),
      ]);
      setFiles(fileData);
      setFolders(folderData);
      setSelectedFileIds((prev) => {
        if (prev.size === 0) return prev;
        const valid = new Set(fileData.map((item) => item.id));
        const next = new Set<number>();
        for (const id of prev) {
          if (valid.has(id)) next.add(id);
        }
        return next;
      });
      setExpandedFolderIds((prev) => {
        if (prev.size > 0) return prev;
        return new Set(folderData.map((f) => f.id));
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "ファイル一覧の取得に失敗しました。");
    } finally {
      setLoading(false);
    }
  }, [q, mime, orphansOnly, unassignedOnly]);

  const loadTrash = useCallback(async () => {
    setLoadingTrash(true);
    try {
      const [fileData, folderData] = await Promise.all([
        api.listTrashedFiles(),
        api.listTrashedFileFolders(),
      ]);
      setTrashedFiles(fileData);
      setTrashedFolders(folderData);
      setSelectedTrashFileIds((prev) => {
        const valid = new Set(fileData.map((item) => item.id));
        const next = new Set<number>();
        for (const id of prev) {
          if (valid.has(id)) next.add(id);
        }
        return next;
      });
      setSelectedTrashFolderIds((prev) => {
        const valid = new Set(folderData.map((item) => item.id));
        const next = new Set<number>();
        for (const id of prev) {
          if (valid.has(id)) next.add(id);
        }
        return next;
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "ゴミ箱の取得に失敗しました。");
    } finally {
      setLoadingTrash(false);
    }
  }, []);

  useEffect(() => {
    void loadFilesAndFolders();
  }, [loadFilesAndFolders]);

  useEffect(() => {
    void loadTrash();
  }, [loadTrash]);

  const fileTree = useMemo(() => buildFileTree(folders, files), [folders, files]);
  const folderMap = useMemo(() => new Map(folders.map((f) => [f.id, f])), [folders]);

  // If selected folder was deleted, reset scope to "all"
  useEffect(() => {
    if (typeof selectedScope === "number" && !folderMap.has(selectedScope)) {
      setSelectedScope("all");
    }
  }, [selectedScope, folderMap]);

  const currentAncestors = useMemo(
    () => (typeof selectedScope === "number" ? getFileFolderAncestors(selectedScope, folders) : []),
    [selectedScope, folders],
  );

  const visibleSubfolders = useMemo(() => {
    if (selectedScope === "all") return [];
    const targetParent = selectedScope === "root" ? null : selectedScope;
    return folders
      .filter((f) => f.parent_id === targetParent)
      .sort((a, b) => a.name.localeCompare(b.name, "ja") || a.id - b.id);
  }, [folders, selectedScope]);

  const visibleFiles = useMemo(() => {
    if (selectedScope === "all") return files;
    if (selectedScope === "root") return files.filter((f) => f.folder_id === null);
    return files.filter((f) => f.folder_id === selectedScope);
  }, [files, selectedScope]);

  useEffect(() => {
    setCurrentPage(1);
  }, [q, mime, orphansOnly, unassignedOnly, selectedScope, pageSize]);

  const paginatedFiles = useMemo(
    () => paginateItems(visibleFiles, currentPage, pageSize),
    [visibleFiles, currentPage, pageSize],
  );

  const pageNumbers = useMemo(
    () => buildPageNumbers(paginatedFiles.currentPage, paginatedFiles.totalPages),
    [paginatedFiles.currentPage, paginatedFiles.totalPages],
  );

  const folderSelectOptions = useMemo(() => {
    if (folderModal?.mode === "edit" && folderModal.folder) {
      const excluded = collectFileFolderDescendantIds(folderModal.folder.id, folders);
      return buildFileFolderSelectOptions(folders, excluded);
    }
    return buildFileFolderSelectOptions(folders);
  }, [folders, folderModal]);

  const allFolderSelectOptions = useMemo(() => buildFileFolderSelectOptions(folders), [folders]);

  const toggleExpandFolder = (folderId: number) => {
    setExpandedFolderIds((prev) => {
      const next = new Set(prev);
      if (next.has(folderId)) next.delete(folderId);
      else next.add(folderId);
      return next;
    });
  };

  const openCreateFolderModal = (parentId: number | null) => {
    setFolderModal({ mode: "create", parentId });
    setFolderNameInput("");
    setFolderParentInput(parentId === null ? "" : String(parentId));
  };

  const openEditFolderModal = (folder: FileFolder) => {
    setFolderModal({ mode: "edit", folder, parentId: folder.parent_id });
    setFolderNameInput(folder.name);
    setFolderParentInput(folder.parent_id === null ? "" : String(folder.parent_id));
  };

  const openUploadModal = (defaultFolderId: number | null) => {
    setUploadFileInput(null);
    setUploadDescInput("");
    setUploadFolderInput(defaultFolderId === null ? "" : String(defaultFolderId));
    setUploadModalOpen(true);
  };

  const handleSubmitUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadFileInput) return;
    const folderId = uploadFolderInput === "" ? null : Number(uploadFolderInput);
    setUploadingFile(true);
    setError(null);
    try {
      const uploaded = await api.uploadFile(uploadFileInput, {
        description: uploadDescInput,
        folder_id: folderId,
      });
      if (folderId !== null) {
        setExpandedFolderIds((prev) => new Set(prev).add(folderId));
      }
      setUploadModalOpen(false);
      setUploadFileInput(null);
      setUploadDescInput("");
      setNotice(
        uploaded.new_version_created
          ? `「${uploaded.original_filename}」の新バージョン（v${uploaded.current_version ?? 2}）をアップロードしました（旧バージョンは履歴に保存されました）。`
          : uploaded.deduplicated
            ? `「${uploaded.original_filename}」は同一内容のファイルが既に登録されていたため再利用しました。`
            : `ファイル「${uploaded.original_filename}」をアップロードしました。`,
      );
      await Promise.all([loadFilesAndFolders(), loadTrash()]);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "ファイルのアップロードに失敗しました。");
    } finally {
      setUploadingFile(false);
    }
  };

  const handleSubmitFolderModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!folderModal) return;
    const trimmed = folderNameInput.trim();
    if (!trimmed) return;
    const parentId = folderParentInput === "" ? null : Number(folderParentInput);
    setSavingFolder(true);
    setError(null);
    try {
      if (folderModal.mode === "create") {
        const created = await api.createFileFolder({ name: trimmed, parent_id: parentId });
        if (parentId !== null) {
          setExpandedFolderIds((prev) => new Set(prev).add(parentId));
        }
        setExpandedFolderIds((prev) => new Set(prev).add(created.id));
        setNotice(`フォルダ「${created.name}」を作成しました。`);
      } else if (folderModal.folder) {
        const updated = await api.updateFileFolder(folderModal.folder.id, {
          name: trimmed,
          parent_id: parentId,
        });
        setNotice(`フォルダ「${updated.name}」を更新しました。`);
      }
      setFolderModal(null);
      await loadFilesAndFolders();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "フォルダの保存に失敗しました。");
    } finally {
      setSavingFolder(false);
    }
  };

  const openDetailModal = async (fileId: number) => {
    setHoverPreview(null);
    setEditingRefKey(null);
    setLoadingDetail(true);
    setError(null);
    try {
      const detail = await api.getFileDetail(fileId);
      setSelectedDetail(detail);
      setEditDesc(detail.description);
      setEditFolderId(detail.folder_id === null ? "" : String(detail.folder_id));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "ファイル詳細の取得に失敗しました。");
    } finally {
      setLoadingDetail(false);
    }
  };

  const handleSaveReferenceDescription = async (
    targetType: "task" | "work_item",
    attachmentId: number,
  ) => {
    if (!selectedDetail) return;
    setSavingRef(true);
    setError(null);
    try {
      if (targetType === "task") {
        await api.updateTaskAttachment(attachmentId, { description: editingRefDesc });
      } else {
        await api.updateAttachment(attachmentId, { description: editingRefDesc });
      }
      const refreshed = await api.getFileDetail(selectedDetail.id);
      setSelectedDetail(refreshed);
      setEditingRefKey(null);
      setNotice("参照元の添付説明を更新しました。");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "参照元の添付説明の更新に失敗しました。");
    } finally {
      setSavingRef(false);
    }
  };

  const handleSaveDescription = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDetail) return;
    setSavingDesc(true);
    setError(null);
    const nextFolderId = editFolderId === "" ? null : Number(editFolderId);
    try {
      const updated = await api.updateFile(selectedDetail.id, {
        description: editDesc,
        folder_id: nextFolderId,
      });
      setSelectedDetail(updated);
      setFiles((prev) =>
        prev.map((f) =>
          f.id === updated.id
            ? { ...f, description: updated.description, folder_id: updated.folder_id }
            : f,
        ),
      );
      setNotice(`「${updated.original_filename}」を更新しました。`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "ファイルの更新に失敗しました。");
    } finally {
      setSavingDesc(false);
    }
  };

  const showHoverPreview = (
    e: React.MouseEvent<HTMLElement> | React.FocusEvent<HTMLElement>,
    file: StoredFile,
  ) => {
    if (!file.description.trim()) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const maxLeft = Math.max(16, window.innerWidth - 420);
    setHoverPreview({
      file,
      top: Math.min(rect.bottom + 8, window.innerHeight - 220),
      left: Math.min(rect.left, maxLeft),
    });
  };

  const handleDeleteFile = async (f: StoredFile, skipConfirm = false) => {
    setError(null);
    if (f.reference_count > 0) {
      setForceTarget(f);
      return;
    }
    if (
      !skipConfirm &&
      !window.confirm(
        `ファイル「${f.original_filename}」をゴミ箱へ移動しますか？（${TRASH_RETENTION_DAYS}日間保持され、復元できます）`,
      )
    ) {
      return;
    }
    try {
      await api.deleteFile(f.id, false);
      if (selectedDetail?.id === f.id) setSelectedDetail(null);
      setNotice(`ファイル「${f.original_filename}」をゴミ箱へ移動しました。`);
      await Promise.all([loadFilesAndFolders(), loadTrash()]);
    } catch (err) {
      if (err instanceof ApiError && err.code === "FILE_IN_USE") {
        setForceTarget(f);
        return;
      }
      setError(err instanceof ApiError ? err.message : "ファイルの削除に失敗しました。");
    }
  };

  const executeBulkTrashFiles = async (targetFiles: StoredFile[], forceReferenced: boolean) => {
    setError(null);
    const results = await Promise.allSettled(
      targetFiles.map((f) => api.deleteFile(f.id, forceReferenced && f.reference_count > 0)),
    );
    const failedIds = new Set<number>();
    const deletedIds = new Set<number>();
    results.forEach((res, idx) => {
      const file = targetFiles[idx];
      if (res.status === "fulfilled") {
        deletedIds.add(file.id);
      } else {
        failedIds.add(file.id);
      }
    });

    if (selectedDetail && deletedIds.has(selectedDetail.id)) {
      setSelectedDetail(null);
    }
    if (deletedIds.size > 0) {
      setNotice(`${deletedIds.size} 件のファイルをゴミ箱へ移動しました。`);
    }
    if (failedIds.size > 0) {
      setError(`${failedIds.size} 件のファイルの削除に失敗しました。`);
      setSelectedFileIds(failedIds);
    } else {
      setSelectedFileIds((prev) => {
        const next = new Set(prev);
        for (const id of deletedIds) next.delete(id);
        return next;
      });
    }
    await Promise.all([loadFilesAndFolders(), loadTrash()]);
  };

  const handleBulkTrashFiles = async (fileIds: number[]) => {
    const idSet = new Set(fileIds);
    const targetFiles = files.filter((f) => idSet.has(f.id));
    if (targetFiles.length === 0) return;
    if (targetFiles.length === 1) {
      await handleDeleteFile(targetFiles[0]);
      return;
    }

    const inUseCount = targetFiles.filter((f) => f.reference_count > 0).length;
    if (inUseCount > 0) {
      setForceBulkFilesTarget(targetFiles);
      return;
    }

    if (
      !window.confirm(
        `選択した ${targetFiles.length} 件のファイルをゴミ箱へ移動しますか？（${TRASH_RETENTION_DAYS}日間保持され、復元できます）`,
      )
    ) {
      return;
    }
    await executeBulkTrashFiles(targetFiles, false);
  };

  const handleDeleteFolder = async (folder: FileFolder, skipConfirm = false) => {
    setError(null);
    const counts = countFileFolderDescendants(folder.id, folders, files);
    if (counts.inUseFileCount > 0) {
      setForceFolderTarget({
        folder,
        inUseFileCount: counts.inUseFileCount,
        referenceCount: counts.inUseFileCount,
      });
      return;
    }
    if (!skipConfirm) {
      const detailText =
        counts.folderCount > 0 || counts.fileCount > 0
          ? `（サブフォルダ ${counts.folderCount} 件・ファイル ${counts.fileCount} 件も含みます）`
          : "";
      if (
        !window.confirm(
          `フォルダ「${folder.name}」${detailText}をゴミ箱へ移動しますか？（${TRASH_RETENTION_DAYS}日間保持され、復元できます）`,
        )
      ) {
        return;
      }
    }
    try {
      await api.deleteFileFolder(folder.id, false);
      setNotice(`フォルダ「${folder.name}」をゴミ箱へ移動しました。`);
      await Promise.all([loadFilesAndFolders(), loadTrash()]);
    } catch (err) {
      if (err instanceof ApiError && err.code === "FILE_IN_USE") {
        setForceFolderTarget({
          folder,
          inUseFileCount: Number(err.details.in_use_file_count ?? 1),
          referenceCount: Number(err.details.reference_count ?? 1),
        });
        return;
      }
      setError(err instanceof ApiError ? err.message : "フォルダの削除に失敗しました。");
    }
  };

  // Drag & Drop handlers
  const resolveDraggedItem = (e: React.DragEvent): FileTreeDragItem | null => {
    if (draggingItem) return draggingItem;
    const raw = e.dataTransfer?.getData(DRAG_MIME) ?? "";
    return parseDragItem(raw);
  };

  const handleDragStart = (e: React.DragEvent, item: FileTreeDragItem) => {
    setHoverPreview(null);
    setDraggingItem(item);
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData(DRAG_MIME, serializeDragItem(item));
  };

  const handleDragEnd = () => {
    setDraggingItem(null);
    setDropTarget(null);
  };

  const canDropItemOnFolder = (item: FileTreeDragItem, targetFolderId: number | null): boolean => {
    if (item.kind === "file" && selectedFileIds.has(item.id) && selectedFileIds.size > 1) {
      return Array.from(selectedFileIds).some((id) =>
        canDropOnFileFolder({ kind: "file", id }, targetFolderId, folders, files),
      );
    }
    return canDropOnFileFolder(item, targetFolderId, folders, files);
  };

  const handleBulkMoveFiles = async (fileIds: number[], targetFolderId: number | null) => {
    const idSet = new Set(fileIds);
    const movableFiles = files.filter((f) => idSet.has(f.id) && f.folder_id !== targetFolderId);
    if (movableFiles.length === 0) {
      setNotice("選択したファイルはすでに指定のフォルダにあります。");
      setSelectedFileIds(new Set());
      return;
    }

    setBulkMoving(true);
    setError(null);
    const movableIdSet = new Set(movableFiles.map((f) => f.id));
    setFiles((curr) =>
      curr.map((f) => (movableIdSet.has(f.id) ? { ...f, folder_id: targetFolderId } : f)),
    );
    if (targetFolderId !== null) {
      setExpandedFolderIds((prev) => new Set(prev).add(targetFolderId));
    }

    try {
      const results = await Promise.allSettled(
        movableFiles.map((f) => api.updateFile(f.id, { folder_id: targetFolderId })),
      );
      const failedIds = new Set<number>();
      let succeeded = 0;
      results.forEach((res, idx) => {
        if (res.status === "fulfilled") {
          succeeded += 1;
        } else {
          failedIds.add(movableFiles[idx].id);
        }
      });

      const destName =
        targetFolderId === null
          ? "ルート（未分類）"
          : `フォルダ「${folderMap.get(targetFolderId)?.name ?? ""}」`;

      if (succeeded > 0) {
        setNotice(`${succeeded} 件のファイルを${destName}へ移動しました。`);
      }
      if (failedIds.size > 0) {
        setError(`${failedIds.size} 件のファイルの移動に失敗しました。`);
        setSelectedFileIds(failedIds);
      } else {
        setSelectedFileIds(new Set());
      }
      await loadFilesAndFolders();
    } finally {
      setBulkMoving(false);
    }
  };

  const handleMoveToFolder = async (item: FileTreeDragItem, targetFolderId: number | null) => {
    if (!canDropItemOnFolder(item, targetFolderId)) return;
    if (item.kind === "file" && selectedFileIds.has(item.id) && selectedFileIds.size > 1) {
      await handleBulkMoveFiles(Array.from(selectedFileIds), targetFolderId);
      return;
    }
    setError(null);
    const prevFolders = folders;
    const prevFiles = files;

    if (item.kind === "file") {
      const file = files.find((f) => f.id === item.id);
      if (!file) return;
      setFiles((curr) =>
        curr.map((f) => (f.id === item.id ? { ...f, folder_id: targetFolderId } : f)),
      );
      try {
        await api.updateFile(item.id, { folder_id: targetFolderId });
        const destName =
          targetFolderId === null
            ? "ルート（未分類）"
            : `フォルダ「${folderMap.get(targetFolderId)?.name ?? ""}」`;
        setNotice(`「${file.original_filename}」を${destName}へ移動しました。`);
        await loadFilesAndFolders();
      } catch (err) {
        setFiles(prevFiles);
        setError(err instanceof ApiError ? err.message : "ファイルの移動に失敗しました。");
      }
      return;
    }

    const folder = folders.find((f) => f.id === item.id);
    if (!folder) return;
    setFolders((curr) =>
      curr.map((f) => (f.id === item.id ? { ...f, parent_id: targetFolderId } : f)),
    );
    if (targetFolderId !== null) {
      setExpandedFolderIds((prev) => new Set(prev).add(targetFolderId));
    }
    try {
      await api.updateFileFolder(item.id, { parent_id: targetFolderId });
      const destName =
        targetFolderId === null
          ? "ルート"
          : `フォルダ「${folderMap.get(targetFolderId)?.name ?? ""}」`;
      setNotice(`フォルダ「${folder.name}」を${destName}へ移動しました。`);
      await loadFilesAndFolders();
    } catch (err) {
      setFolders(prevFolders);
      setError(err instanceof ApiError ? err.message : "フォルダの移動に失敗しました。");
    }
  };

  const handleDropOnTrash = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const item = resolveDraggedItem(e);
    setDraggingItem(null);
    setDropTarget(null);
    if (!item) return;

    if (item.kind === "file") {
      const file = files.find((f) => f.id === item.id);
      if (file) {
        await handleDeleteFile(file, true);
      }
      return;
    }

    const folder = folders.find((f) => f.id === item.id);
    if (folder) {
      await handleDeleteFolder(folder, true);
    }
  };

  const handleFolderDragOver = (e: React.DragEvent, targetFolderId: number | null) => {
    const item = resolveDraggedItem(e);
    if (!item || !canDropItemOnFolder(item, targetFolderId)) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = "move";
    setDropTarget(
      targetFolderId === null ? { kind: "root" } : { kind: "folder", id: targetFolderId },
    );
  };

  const handleFolderDrop = async (e: React.DragEvent, targetFolderId: number | null) => {
    e.preventDefault();
    e.stopPropagation();
    const item = resolveDraggedItem(e);
    setDraggingItem(null);
    setDropTarget(null);
    if (!item) return;
    await handleMoveToFolder(item, targetFolderId);
  };

  const handleTrashDragOver = (e: React.DragEvent) => {
    const item = resolveDraggedItem(e);
    if (!item) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = "move";
    setDropTarget({ kind: "trash" });
  };

  // Trash actions
  const handleRestoreFile = async (f: TrashedFile) => {
    setError(null);
    try {
      await api.restoreFile(f.id);
      setNotice(`ファイル「${f.original_filename}」を復元しました。`);
      await Promise.all([loadFilesAndFolders(), loadTrash()]);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "ファイルの復元に失敗しました。");
    }
  };

  const handleRestoreFolder = async (folder: TrashedFileFolder) => {
    setError(null);
    try {
      await api.restoreFileFolder(folder.id);
      setNotice(`フォルダ「${folder.name}」を復元しました。`);
      await Promise.all([loadFilesAndFolders(), loadTrash()]);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "フォルダの復元に失敗しました。");
    }
  };

  const handlePermanentDeleteFile = async (f: TrashedFile) => {
    if (
      !window.confirm(
        `ファイル「${f.original_filename}」を完全に削除しますか？この操作は取り消せません。`,
      )
    ) {
      return;
    }
    setError(null);
    try {
      await api.permanentlyDeleteFile(f.id);
      setNotice(`ファイル「${f.original_filename}」を完全に削除しました。`);
      await loadTrash();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "ファイルの完全削除に失敗しました。");
    }
  };

  const handlePermanentDeleteFolder = async (folder: TrashedFileFolder) => {
    if (
      !window.confirm(
        `フォルダ「${folder.name}」と配下のゴミ箱ファイルを完全に削除しますか？この操作は取り消せません。`,
      )
    ) {
      return;
    }
    setError(null);
    try {
      await api.permanentlyDeleteFileFolder(folder.id);
      setNotice(`フォルダ「${folder.name}」を完全に削除しました。`);
      await loadTrash();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "フォルダの完全削除に失敗しました。");
    }
  };

  const totalSelectedTrashCount = selectedTrashFileIds.size + selectedTrashFolderIds.size;
  const totalTrashCount = trashedFiles.length + trashedFolders.length;

  const handlePurgeSelectedTrash = async () => {
    const fileIds = Array.from(selectedTrashFileIds);
    const folderIds = Array.from(selectedTrashFolderIds);
    if (fileIds.length === 0 && folderIds.length === 0) return;
    if (
      !window.confirm(
        `選択した ${fileIds.length + folderIds.length} 件の項目を完全に削除しますか？この操作は取り消せません。`,
      )
    ) {
      return;
    }
    setError(null);
    try {
      const res = await api.purgeFileTrash(fileIds, folderIds);
      setSelectedTrashFileIds(new Set());
      setSelectedTrashFolderIds(new Set());
      const parts: string[] = [];
      if (res.deleted_count > 0) {
        parts.push(`ファイル ${res.deleted_count} 件 (${(res.freed_bytes / 1024).toFixed(1)} KB 解放)`);
      }
      if ((res.deleted_folders ?? 0) > 0) {
        parts.push(`フォルダ ${res.deleted_folders} 件`);
      }
      setNotice(`${parts.join("・") || "選択項目"}を完全に削除しました。`);
      await loadTrash();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "選択項目の完全削除に失敗しました。");
    }
  };

  const toggleFileSelection = (id: number) => {
    setSelectedFileIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allPageFilesSelected =
    paginatedFiles.items.length > 0 &&
    paginatedFiles.items.every((f) => selectedFileIds.has(f.id));

  const toggleSelectAllPageFiles = () => {
    setSelectedFileIds((prev) => {
      const next = new Set(prev);
      if (allPageFilesSelected) {
        for (const f of paginatedFiles.items) {
          next.delete(f.id);
        }
      } else {
        for (const f of paginatedFiles.items) {
          next.add(f.id);
        }
      }
      return next;
    });
  };

  useEffect(() => {
    if (!contextMenu) return;
    const closeMenu = () => setContextMenu(null);
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setContextMenu(null);
      }
    };
    window.addEventListener("mousedown", closeMenu);
    window.addEventListener("scroll", closeMenu, true);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("mousedown", closeMenu);
      window.removeEventListener("scroll", closeMenu, true);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [contextMenu]);

  const handleFileRowContextMenu = (e: React.MouseEvent, file: StoredFile) => {
    e.preventDefault();
    setHoverPreview(null);
    const targetIds =
      selectedFileIds.has(file.id) && selectedFileIds.size > 0
        ? Array.from(selectedFileIds)
        : [file.id];
    const menuWidth = 220;
    const menuHeight = 144;
    const x = Math.min(e.clientX, Math.max(8, window.innerWidth - menuWidth - 8));
    const y = Math.min(e.clientY, Math.max(8, window.innerHeight - menuHeight - 8));
    setContextMenu({ x, y, targetFileIds: targetIds });
  };

  const toggleTrashFileSelection = (id: number) => {
    setSelectedTrashFileIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleTrashFolderSelection = (id: number) => {
    setSelectedTrashFolderIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAllTrashFiles = () => {
    if (selectedTrashFileIds.size === trashedFiles.length) {
      setSelectedTrashFileIds(new Set());
    } else {
      setSelectedTrashFileIds(new Set(trashedFiles.map((f) => f.id)));
    }
  };

  const renderFolderTreeNode = (node: FileFolderTreeNode, depth: number) => {
    const { folder } = node;
    const isSelected = selectedScope === folder.id;
    const isExpanded = expandedFolderIds.has(folder.id);
    const hasChildren = node.folders.length > 0;
    const isDropOver = dropTarget?.kind === "folder" && dropTarget.id === folder.id;

    return (
      <div key={folder.id}>
        <div
          draggable
          data-folder-id={folder.id}
          onDragStart={(e) => handleDragStart(e, { kind: "folder", id: folder.id })}
          onDragEnd={handleDragEnd}
          onDragOver={(e) => handleFolderDragOver(e, folder.id)}
          onDragLeave={() => {
            if (isDropOver) setDropTarget(null);
          }}
          onDrop={(e) => void handleFolderDrop(e, folder.id)}
          style={{ paddingLeft: `${depth * 14 + 8}px` }}
          className={`group flex items-center gap-1 rounded-lg pr-1.5 py-1.5 text-xs transition-colors select-none ${
            isDropOver
              ? "bg-blue-100 ring-2 ring-blue-500 text-blue-900"
              : isSelected
                ? "bg-slate-900 text-white"
                : "text-slate-700 hover:bg-slate-100"
          }`}
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              toggleExpandFolder(folder.id);
            }}
            aria-label={isExpanded ? `${folder.name} を折りたたむ` : `${folder.name} を展開`}
            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded ${
              hasChildren ? "opacity-80 hover:opacity-100" : "opacity-0 pointer-events-none"
            }`}
          >
            {isExpanded ? (
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setSelectedScope(folder.id)}
            title={folder.name}
            className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
          >
            {isSelected || isExpanded ? (
              <FolderOpen
                className={`h-3.5 w-3.5 shrink-0 ${isSelected ? "text-amber-300" : "text-amber-500"}`}
                aria-hidden="true"
              />
            ) : (
              <Folder
                className={`h-3.5 w-3.5 shrink-0 ${isSelected ? "text-amber-300" : "text-amber-500"}`}
                aria-hidden="true"
              />
            )}
            <span className="truncate font-medium">{folder.name}</span>
            <span
              className={`ml-auto shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                isSelected ? "bg-white/20 text-white" : "bg-slate-100 text-slate-600"
              }`}
            >
              {node.totalFileCount}
            </span>
          </button>

          <div className="hidden shrink-0 items-center gap-0.5 group-hover:flex group-focus-within:flex">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                openCreateFolderModal(folder.id);
              }}
              aria-label={`${folder.name} 内にサブフォルダを作成`}
              title="サブフォルダを作成"
              className={`rounded p-1 ${
                isSelected ? "hover:bg-white/20 text-white" : "hover:bg-slate-200 text-slate-500"
              }`}
            >
              <FolderPlus className="h-3 w-3" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                openEditFolderModal(folder);
              }}
              aria-label={`${folder.name} を編集`}
              title="フォルダを編集"
              className={`rounded p-1 ${
                isSelected ? "hover:bg-white/20 text-white" : "hover:bg-slate-200 text-slate-500"
              }`}
            >
              <Pencil className="h-3 w-3" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void handleDeleteFolder(folder);
              }}
              aria-label={`${folder.name} をゴミ箱へ移動`}
              title="ゴミ箱へ移動"
              className={`rounded p-1 ${
                isSelected
                  ? "hover:bg-rose-500/40 text-rose-200"
                  : "hover:bg-rose-100 text-slate-400 hover:text-rose-600"
              }`}
            >
              <Trash2 className="h-3 w-3" aria-hidden="true" />
            </button>
          </div>
        </div>

        {hasChildren && isExpanded && (
          <div className="mt-0.5 space-y-0.5">
            {node.folders.map((child) => renderFolderTreeNode(child, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  // Mouse drag resizing for folder tree / file list divider
  useEffect(() => {
    if (!isResizing) return;

    const handleMouseMove = (e: MouseEvent) => {
      const rect = layoutContainerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const nextWidth = clampFileSidebarWidth(e.clientX - rect.left);
      setSidebarWidth(nextWidth);
    };

    const handleMouseUp = () => {
      setIsResizing(false);
    };

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };
  }, [isResizing]);

  useEffect(() => {
    if (!isResizing) {
      try {
        window.localStorage.setItem(FILE_SIDEBAR_WIDTH_STORAGE_KEY, String(sidebarWidth));
      } catch {
        // ignore storage failure
      }
    }
  }, [sidebarWidth, isResizing]);

  const isTrashDropOver = dropTarget?.kind === "trash";
  const isRootDropOver = dropTarget?.kind === "root";

  return (
    <div
      className={`space-y-5 ${draggingItem ? "select-none" : ""} ${
        isResizing ? "select-none cursor-col-resize" : ""
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-bold text-slate-900">ファイル管理</h1>
          <p className="text-sm text-slate-500">
            SHA-256 ハッシュで重複排除されたファイルをフォルダ階層で整理できます。ファイルやフォルダはドラッグ＆ドロップで別フォルダやゴミ箱へ移動できます。
          </p>
        </div>
        {activeTab === "files" && (
          <div className="ml-auto flex shrink-0 flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                openCreateFolderModal(typeof selectedScope === "number" ? selectedScope : null)
              }
              className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
            >
              <FolderPlus className="h-4 w-4" aria-hidden="true" />
              新規フォルダ
            </button>
            <button
              type="button"
              onClick={() =>
                openUploadModal(typeof selectedScope === "number" ? selectedScope : null)
              }
              className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
            >
              <Upload className="h-4 w-4" aria-hidden="true" />
              ファイルアップロード
            </button>
          </div>
        )}
      </div>

      {/* Tabs: Files / Trash (Trash tab also acts as a drop target) */}
      <div
        role="tablist"
        aria-label="ファイル管理表示切替"
        className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xs"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "files"}
          onClick={() => setActiveTab("files")}
          className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
            activeTab === "files"
              ? "bg-slate-900 text-white shadow-2xs"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          <span>ファイル一覧</span>
          <span
            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
              activeTab === "files" ? "bg-white/20 text-white" : "bg-slate-100 text-slate-700"
            }`}
          >
            {files.length}
          </span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "trash"}
          data-drop-trash="true"
          onClick={() => {
            setActiveTab("trash");
            void loadTrash();
          }}
          onDragOver={handleTrashDragOver}
          onDragLeave={() => {
            if (isTrashDropOver) setDropTarget(null);
          }}
          onDrop={(e) => void handleDropOnTrash(e)}
          className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-all ${
            isTrashDropOver
              ? "bg-rose-600 text-white ring-2 ring-rose-400 ring-offset-1 scale-105"
              : draggingItem
                ? "border-2 border-dashed border-rose-400 bg-rose-50 text-rose-700"
                : activeTab === "trash"
                  ? "bg-rose-600 text-white shadow-2xs"
                  : "text-slate-600 hover:bg-rose-50 hover:text-rose-700"
          }`}
        >
          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{draggingItem ? "ゴミ箱（ここにドロップ）" : "ゴミ箱"}</span>
          <span
            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
              activeTab === "trash" || isTrashDropOver
                ? "bg-white/20 text-white"
                : "bg-rose-50 text-rose-700"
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
      {notice && (
        <div
          role="status"
          className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700"
        >
          {notice}
        </div>
      )}

      {activeTab === "trash" ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs text-amber-900">
            <span>
              ゴミ箱のファイル・フォルダは削除から <strong>{TRASH_RETENTION_DAYS} 日</strong>{" "}
              経過すると自動的に完全削除されます。手動で選択して完全に削除することもできます。
            </span>
            <button
              type="button"
              disabled={totalSelectedTrashCount === 0}
              onClick={() => void handlePurgeSelectedTrash()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-rose-700 disabled:opacity-40"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              選択したファイルを完全に削除 ({totalSelectedTrashCount})
            </button>
          </div>

          {loadingTrash ? (
            <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-400">
              読み込み中...
            </div>
          ) : totalTrashCount === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-400">
              ゴミ箱にファイルやフォルダはありません。
            </div>
          ) : (
            <div className="space-y-4">
              {trashedFolders.length > 0 && (
                <section
                  aria-label="ゴミ箱のフォルダ"
                  className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-x-auto"
                >
                  <div className="border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-semibold text-slate-600">
                    フォルダ ({trashedFolders.length})
                  </div>
                  <table className="w-full text-left text-sm">
                    <tbody className="divide-y divide-slate-100">
                      {trashedFolders.map((folder) => {
                        const remainingDays = getRemainingTrashDays(folder.expires_at);
                        return (
                          <tr
                            key={folder.id}
                            className="align-top hover:bg-slate-50/70 transition-colors"
                          >
                            <td className="w-10 px-4 py-3">
                              <input
                                type="checkbox"
                                checked={selectedTrashFolderIds.has(folder.id)}
                                onChange={() => toggleTrashFolderSelection(folder.id)}
                                aria-label={`フォルダ ${folder.name} を選択`}
                                className="rounded border-slate-300"
                              />
                            </td>
                            <td className="px-4 py-3">
                              <div className="inline-flex items-center gap-1.5 font-medium text-slate-800">
                                <Folder className="h-4 w-4 text-amber-500" aria-hidden="true" />
                                <span>{folder.name}</span>
                              </div>
                              {folder.folder_path && (
                                <div className="mt-0.5 text-xs text-slate-500">
                                  元の場所: {folder.folder_path}
                                </div>
                              )}
                            </td>
                            <td className="px-4 py-3 text-xs text-slate-600">
                              <div>{formatTrashDateTime(folder.deleted_at)}</div>
                              <div className="mt-0.5 text-amber-700 font-medium">
                                あと {remainingDays} 日で自動削除
                              </div>
                            </td>
                            <td className="px-4 py-3 text-right">
                              <div className="inline-flex items-center gap-1.5">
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
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </section>
              )}

              {trashedFiles.length > 0 && (
                <section
                  aria-label="ゴミ箱のファイル"
                  className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-x-auto"
                >
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                      <tr>
                        <th className="w-10 px-4 py-3">
                          <input
                            type="checkbox"
                            checked={
                              trashedFiles.length > 0 &&
                              selectedTrashFileIds.size === trashedFiles.length
                            }
                            onChange={toggleSelectAllTrashFiles}
                            aria-label="ゴミ箱のファイルをすべて選択"
                            className="rounded border-slate-300"
                          />
                        </th>
                        <th className="px-4 py-3">ファイル名</th>
                        <th className="px-4 py-3">MIME / サイズ</th>
                        <th className="px-4 py-3">削除日時 / 自動削除まで</th>
                        <th className="px-4 py-3 text-right">操作</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {trashedFiles.map((f) => {
                        const remainingDays = getRemainingTrashDays(f.expires_at);
                        return (
                          <tr
                            key={f.id}
                            className="align-top hover:bg-slate-50/70 transition-colors"
                          >
                            <td className="px-4 py-3">
                              <input
                                type="checkbox"
                                checked={selectedTrashFileIds.has(f.id)}
                                onChange={() => toggleTrashFileSelection(f.id)}
                                aria-label={`${f.original_filename} を選択`}
                                className="rounded border-slate-300"
                              />
                            </td>
                            <td className="px-4 py-3">
                              <div className="font-medium text-slate-800">{f.original_filename}</div>
                              {f.folder_path && (
                                <div className="mt-0.5 text-xs text-slate-500">
                                  元のフォルダ: {f.folder_path}
                                </div>
                              )}
                              {f.description.trim() && (
                                <div className="mt-0.5 max-w-md truncate text-xs text-slate-500">
                                  {f.description.replace(/\s+/g, " ").trim()}
                                </div>
                              )}
                            </td>
                            <td className="px-4 py-3 text-xs text-slate-600">
                              <div>{f.content_type}</div>
                              <div>{(f.file_size / 1024).toFixed(1)} KB</div>
                            </td>
                            <td className="px-4 py-3 text-xs text-slate-600">
                              <div>{formatTrashDateTime(f.deleted_at)}</div>
                              <div className="mt-0.5 text-amber-700 font-medium">
                                あと {remainingDays} 日で自動削除
                              </div>
                            </td>
                            <td className="px-4 py-3 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => void handleRestoreFile(f)}
                                  className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-100"
                                >
                                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                                  復元
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handlePermanentDeleteFile(f)}
                                  className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-100"
                                >
                                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                  完全に削除
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </section>
              )}
            </div>
          )}
        </div>
      ) : (
        <div
          ref={layoutContainerRef}
          className="flex flex-col gap-5 lg:flex-row lg:items-stretch lg:gap-0"
        >
          {/* Left Sidebar: Folder Tree */}
          <aside
            aria-label="フォルダ階層"
            style={{ ["--file-sidebar-w" as string]: `${sidebarWidth}px` }}
            className="w-full shrink-0 rounded-xl border border-slate-200 bg-white p-3 shadow-xs space-y-2 lg:w-[var(--file-sidebar-w)] lg:self-start"
          >
            <div className="flex items-center justify-between px-1">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                フォルダ
              </h2>
              <button
                type="button"
                onClick={() => openCreateFolderModal(null)}
                aria-label="ルートにフォルダを作成"
                title="ルートにフォルダを作成"
                className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900"
              >
                <FolderPlus className="h-3.5 w-3.5" aria-hidden="true" />
                追加
              </button>
            </div>

            <div className="space-y-0.5">
              <button
                type="button"
                onClick={() => setSelectedScope("all")}
                className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                  selectedScope === "all"
                    ? "bg-slate-900 text-white"
                    : "text-slate-700 hover:bg-slate-100"
                }`}
              >
                <span>すべてのファイル</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                    selectedScope === "all"
                      ? "bg-white/20 text-white"
                      : "bg-slate-100 text-slate-600"
                  }`}
                >
                  {files.length}
                </span>
              </button>

              <button
                type="button"
                data-drop-root="true"
                onClick={() => setSelectedScope("root")}
                onDragOver={(e) => handleFolderDragOver(e, null)}
                onDragLeave={() => {
                  if (isRootDropOver) setDropTarget(null);
                }}
                onDrop={(e) => void handleFolderDrop(e, null)}
                className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                  isRootDropOver
                    ? "bg-blue-100 ring-2 ring-blue-500 text-blue-900"
                    : selectedScope === "root"
                      ? "bg-slate-900 text-white"
                      : "text-slate-700 hover:bg-slate-100"
                }`}
              >
                <span>ルート（未分類）</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                    selectedScope === "root"
                      ? "bg-white/20 text-white"
                      : "bg-slate-100 text-slate-600"
                  }`}
                >
                  {fileTree.files.length}
                </span>
              </button>
            </div>

            <div className="border-t border-slate-100 pt-2 space-y-0.5">
              {fileTree.folders.length === 0 ? (
                <p className="px-2 py-3 text-center text-xs text-slate-400">
                  フォルダはまだありません
                </p>
              ) : (
                fileTree.folders.map((node) => renderFolderTreeNode(node, 0))
              )}
            </div>

            {/* Sidebar Trash Drop Zone */}
            <div
              data-drop-trash="sidebar"
              onDragOver={handleTrashDragOver}
              onDragLeave={() => {
                if (isTrashDropOver) setDropTarget(null);
              }}
              onDrop={(e) => void handleDropOnTrash(e)}
              className={`mt-2 flex items-center justify-center gap-1.5 rounded-lg border border-dashed px-3 py-2.5 text-xs font-medium transition-colors ${
                isTrashDropOver
                  ? "border-rose-500 bg-rose-100 text-rose-800 ring-2 ring-rose-400"
                  : draggingItem
                    ? "border-rose-300 bg-rose-50/80 text-rose-700"
                    : "border-slate-200 bg-slate-50/70 text-slate-500"
              }`}
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>ここにドロップしてゴミ箱へ</span>
            </div>
          </aside>

          {/* Draggable Resizer Handle (Desktop) */}
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="フォルダツリーとファイル一覧の境界をリサイズ"
            aria-valuemin={MIN_FILE_SIDEBAR_WIDTH}
            aria-valuemax={MAX_FILE_SIDEBAR_WIDTH}
            aria-valuenow={sidebarWidth}
            tabIndex={0}
            title="ドラッグで幅を変更（ダブルクリックで初期幅に戻す）"
            onMouseDown={() => setIsResizing(true)}
            onDoubleClick={() => setSidebarWidth(DEFAULT_FILE_SIDEBAR_WIDTH)}
            onKeyDown={(e) => {
              if (e.key === "ArrowLeft") {
                e.preventDefault();
                setSidebarWidth((w) => clampFileSidebarWidth(w - 20));
              } else if (e.key === "ArrowRight") {
                e.preventDefault();
                setSidebarWidth((w) => clampFileSidebarWidth(w + 20));
              } else if (e.key === "Home") {
                e.preventDefault();
                setSidebarWidth(MIN_FILE_SIDEBAR_WIDTH);
              } else if (e.key === "End") {
                e.preventDefault();
                setSidebarWidth(MAX_FILE_SIDEBAR_WIDTH);
              }
            }}
            className="group hidden w-4 shrink-0 cursor-col-resize items-stretch justify-center px-1.5 focus-visible:outline-none lg:flex"
          >
            <div
              className={`w-1 rounded-full transition-colors ${
                isResizing
                  ? "bg-blue-500"
                  : "bg-slate-200 group-hover:bg-blue-400 group-focus-visible:bg-blue-500"
              }`}
            />
          </div>

          {/* Right Main Area: Filters + Breadcrumb + Subfolders + Files */}
          <div className="min-w-0 flex-1 space-y-4">
            {/* Filters */}
            <div className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="flex-1 min-w-[200px]">
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  検索（ファイル名 / 説明 / ハッシュ）
                </label>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                  <input
                    type="text"
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-1.5 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">MIME 種別</label>
                <select
                  value={mime}
                  onChange={(e) => setMime(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                >
                  <option value="">すべて</option>
                  <option value="image/">画像 (image/*)</option>
                  <option value="application/pdf">PDF</option>
                  <option value="text/">テキスト (text/*)</option>
                </select>
              </div>
              <label className="inline-flex items-center gap-2 pb-1.5 text-sm text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={orphansOnly}
                  onChange={(e) => setOrphansOnly(e.target.checked)}
                  className="rounded border-slate-300"
                />
                未参照ファイル
              </label>
              <label className="inline-flex items-center gap-2 pb-1.5 text-sm text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={unassignedOnly}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setUnassignedOnly(checked);
                    if (checked && typeof selectedScope === "number") {
                      setSelectedScope("all");
                    }
                  }}
                  className="rounded border-slate-300"
                />
                フォルダ未割当てファイル
              </label>
            </div>

            {/* Breadcrumb bar */}
            <nav
              aria-label="現在のフォルダ"
              className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600"
            >
              <div className="flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  onClick={() => setSelectedScope("all")}
                  className={`rounded px-1.5 py-0.5 hover:bg-slate-200/70 ${
                    selectedScope === "all" ? "font-bold text-slate-900" : ""
                  }`}
                >
                  すべてのファイル
                </button>
                {selectedScope === "root" && (
                  <>
                    <ChevronRight className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                    <span className="font-bold text-slate-900">ルート（未分類）</span>
                  </>
                )}
                {currentAncestors.map((anc) => (
                  <span key={anc.id} className="inline-flex items-center gap-1">
                    <ChevronRight className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                    <button
                      type="button"
                      onClick={() => setSelectedScope(anc.id)}
                      className={`rounded px-1.5 py-0.5 hover:bg-slate-200/70 ${
                        selectedScope === anc.id ? "font-bold text-slate-900" : ""
                      }`}
                    >
                      {anc.name}
                    </button>
                  </span>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-slate-500">
                  {paginatedFiles.totalItems === 0
                    ? "0 件のファイル"
                    : `全 ${paginatedFiles.totalItems} 件中 ${paginatedFiles.startIndex}〜${paginatedFiles.endIndex} 件表示`}
                </span>
                <label className="inline-flex items-center gap-1.5 text-slate-600">
                  <span>表示件数</span>
                  <select
                    value={String(pageSize)}
                    onChange={(e) => {
                      const v = e.target.value;
                      setPageSize(v === "all" ? "all" : (Number(v) as PageSizeOption));
                    }}
                    aria-label="1ページあたりの表示件数"
                    className="rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-700"
                  >
                    {FILE_PAGE_SIZE_OPTIONS.map((opt) => (
                      <option key={String(opt)} value={String(opt)}>
                        {opt === "all" ? "all" : `${opt}件`}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </nav>

            {loading ? (
              <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-400">
                読み込み中...
              </div>
            ) : visibleFiles.length === 0 && visibleSubfolders.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-400">
                条件に一致するファイルはありません。
              </div>
            ) : (
              <div className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <tr>
                      <th className="w-10 px-4 py-3">
                        <input
                          type="checkbox"
                          checked={allPageFilesSelected}
                          disabled={paginatedFiles.items.length === 0}
                          onChange={toggleSelectAllPageFiles}
                          aria-label="表示中のファイルをすべて選択"
                          className="rounded border-slate-300"
                        />
                      </th>
                      <th className="px-4 py-3">ファイル名</th>
                      <th className="px-4 py-3">アップロード日時</th>
                      <th className="px-4 py-3">操作</th>
                      <th className="px-4 py-3">参照数</th>
                      <th className="px-4 py-3">MIME/サイズ</th>
                      <th className="px-4 py-3">SHA-256</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {visibleSubfolders.map((sub) => {
                      const isOver = dropTarget?.kind === "folder" && dropTarget.id === sub.id;
                      const counts = countFileFolderDescendants(sub.id, folders, files);
                      return (
                        <tr
                          key={`folder-${sub.id}`}
                          draggable
                          data-main-folder-id={sub.id}
                          onDragStart={(e) =>
                            handleDragStart(e, { kind: "folder", id: sub.id })
                          }
                          onDragEnd={handleDragEnd}
                          onDragOver={(e) => handleFolderDragOver(e, sub.id)}
                          onDragLeave={() => {
                            if (isOver) setDropTarget(null);
                          }}
                          onDrop={(e) => void handleFolderDrop(e, sub.id)}
                          className={`transition-colors ${
                            isOver ? "bg-blue-50 ring-2 ring-inset ring-blue-500" : "hover:bg-slate-50/70"
                          }`}
                        >
                          <td className="w-10 px-4 py-3" />
                          <td className="px-4 py-3" colSpan={2}>
                            <div className="flex items-center gap-2">
                              <GripVertical
                                className="h-4 w-4 shrink-0 cursor-grab text-slate-300"
                                aria-hidden="true"
                              />
                              <button
                                type="button"
                                onClick={() => setSelectedScope(sub.id)}
                                className="inline-flex items-center gap-2 font-medium text-slate-800 hover:text-blue-700"
                              >
                                <Folder className="h-4 w-4 text-amber-500" aria-hidden="true" />
                                <span>{sub.name}</span>
                              </button>
                              <span className="text-xs text-slate-400">
                                ({counts.fileCount} 件)
                              </span>
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => openEditFolderModal(sub)}
                                aria-label={`${sub.name} を編集`}
                                className="rounded-md border border-slate-200 px-2 py-1 text-xs text-slate-600 hover:bg-slate-100"
                              >
                                編集
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeleteFolder(sub)}
                                aria-label={`${sub.name} を削除`}
                                className="rounded-md border border-rose-200 px-2 py-1 text-xs text-rose-600 hover:bg-rose-50"
                              >
                                削除
                              </button>
                            </div>
                          </td>
                          <td className="px-4 py-3" colSpan={3} />
                        </tr>
                      );
                    })}

                    {paginatedFiles.items.map((f) => {
                      const hasDesc = Boolean(f.description.trim());
                      const isFileSelected = selectedFileIds.has(f.id);
                      const fileAncestors =
                        selectedScope === "all" && f.folder_id !== null
                          ? getFileFolderAncestors(f.folder_id, folders)
                          : [];
                      return (
                        <tr
                          key={f.id}
                          draggable
                          data-file-id={f.id}
                          onDragStart={(e) => handleDragStart(e, { kind: "file", id: f.id })}
                          onDragEnd={handleDragEnd}
                          onContextMenu={(e) => handleFileRowContextMenu(e, f)}
                          className={`align-top transition-colors ${
                            draggingItem?.kind === "file" && draggingItem.id === f.id
                              ? "opacity-50 bg-blue-50/40"
                              : isFileSelected
                                ? "bg-blue-50/50 hover:bg-blue-50/80"
                                : "hover:bg-slate-50/70"
                          }`}
                        >
                          <td className="w-10 px-4 py-3">
                            <input
                              type="checkbox"
                              checked={isFileSelected}
                              onChange={() => toggleFileSelection(f.id)}
                              aria-label={`${f.original_filename} を選択`}
                              className="mt-0.5 rounded border-slate-300"
                            />
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex items-start gap-2">
                              <GripVertical
                                className="mt-0.5 h-4 w-4 shrink-0 cursor-grab text-slate-300"
                                aria-hidden="true"
                              />
                              <div className="min-w-0">
                                <button
                                  type="button"
                                  onClick={() => void openDetailModal(f.id)}
                                  onMouseEnter={(e) => showHoverPreview(e, f)}
                                  onMouseLeave={() => setHoverPreview(null)}
                                  onFocus={(e) => showHoverPreview(e, f)}
                                  onBlur={() => setHoverPreview(null)}
                                  className="group inline-flex items-center gap-1.5 text-left font-medium text-blue-700 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
                                >
                                  <span>{f.original_filename}</span>
                                  {hasDesc && (
                                    <FileText
                                      className="h-3.5 w-3.5 shrink-0 text-slate-400 group-hover:text-blue-600"
                                      aria-label="説明あり"
                                    />
                                  )}
                                </button>
                                {(f.version_count ?? 0) > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => setVersionHistoryFile(f)}
                                    title="過去バージョンと差分を確認"
                                    className="ml-1.5 inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100"
                                  >
                                    <History className="h-3 w-3" aria-hidden="true" />
                                    <span>
                                      v{f.current_version ?? (f.version_count ?? 0) + 1}（履歴{" "}
                                      {f.version_count}）
                                    </span>
                                  </button>
                                )}
                                {fileAncestors.length > 0 && (
                                  <div className="mt-0.5 inline-flex items-center gap-1 rounded bg-amber-50 px-1.5 py-0.5 text-[11px] text-amber-800 ml-1.5">
                                    <Folder className="h-3 w-3 text-amber-500" aria-hidden="true" />
                                    <span>{fileAncestors.map((a) => a.name).join(" / ")}</span>
                                  </div>
                                )}
                                {hasDesc && (
                                  <div className="mt-0.5 max-w-md truncate text-xs text-slate-500">
                                    {f.description.replace(/\s+/g, " ").trim()}
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">
                            {formatJstDateTime(f.created_at)}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <a
                              href={api.getFileDownloadUrl(f.id, f.original_filename)}
                              className="inline-flex items-center gap-1 rounded-md bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-700 hover:bg-blue-100"
                            >
                              <Download className="h-3.5 w-3.5" />
                              DL
                            </a>
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => void openDetailModal(f.id)}
                              className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold transition-opacity hover:opacity-80 ${
                                f.reference_count > 0
                                  ? "bg-blue-50 text-blue-700"
                                  : "bg-amber-50 text-amber-700"
                              }`}
                            >
                              {f.reference_count} 件
                            </button>
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-600">
                            <div>{f.content_type}</div>
                            <div>{(f.file_size / 1024).toFixed(1)} KB</div>
                          </td>
                          <td className="px-4 py-3 font-mono text-xs text-slate-600">
                            <span className="inline-flex items-center gap-1">
                              {f.sha256_hash.slice(0, 12)}...
                              <button
                                type="button"
                                onClick={() => navigator.clipboard?.writeText(f.sha256_hash)}
                                aria-label="ハッシュをコピー"
                                className="rounded p-0.5 text-slate-400 hover:text-slate-700"
                              >
                                <Copy className="h-3.5 w-3.5" />
                              </button>
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {paginatedFiles.totalItems > 0 && (
                  <nav
                    aria-label="ページネーション"
                    className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/70 px-4 py-2.5 text-xs text-slate-600"
                  >
                    <span>
                      ページ {paginatedFiles.currentPage} / {paginatedFiles.totalPages}（全{" "}
                      {paginatedFiles.totalItems} 件）
                    </span>
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        disabled={paginatedFiles.currentPage <= 1}
                        onClick={() =>
                          setCurrentPage(Math.max(1, paginatedFiles.currentPage - 1))
                        }
                        className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                      >
                        <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                        前へ
                      </button>
                      {pageNumbers.map((entry, idx) =>
                        entry === "ellipsis" ? (
                          <span
                            key={`ellipsis-${idx}`}
                            className="px-1.5 text-slate-400"
                            aria-hidden="true"
                          >
                            …
                          </span>
                        ) : (
                          <button
                            key={entry}
                            type="button"
                            aria-current={
                              entry === paginatedFiles.currentPage ? "page" : undefined
                            }
                            onClick={() => setCurrentPage(entry)}
                            className={`min-w-[28px] rounded-md px-2 py-1 text-xs font-medium transition-colors ${
                              entry === paginatedFiles.currentPage
                                ? "bg-slate-900 text-white"
                                : "border border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                            }`}
                          >
                            {entry}
                          </button>
                        ),
                      )}
                      <button
                        type="button"
                        disabled={paginatedFiles.currentPage >= paginatedFiles.totalPages}
                        onClick={() =>
                          setCurrentPage(
                            Math.min(paginatedFiles.totalPages, paginatedFiles.currentPage + 1),
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                      >
                        次へ
                        <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </nav>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Hover Description Popover */}
      {hoverPreview && (
        <div
          role="tooltip"
          style={{ top: `${hoverPreview.top}px`, left: `${hoverPreview.left}px` }}
          className="pointer-events-none fixed z-40 w-[400px] max-w-[calc(100vw-2rem)] max-h-60 overflow-hidden rounded-xl border border-slate-200 bg-white p-3.5 shadow-lg"
        >
          <div className="mb-1.5 flex items-center gap-1.5 border-b border-slate-100 pb-1.5 text-xs font-semibold text-slate-700">
            <FileText className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
            <span className="truncate">{hoverPreview.file.original_filename} の説明</span>
          </div>
          <div className="max-h-44 overflow-y-auto text-xs">
            <MarkdownView content={hoverPreview.file.description} />
          </div>
        </div>
      )}

      {/* Folder Create / Edit Modal */}
      {folderModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={folderModal.mode === "create" ? "フォルダ作成" : "フォルダ編集"}
          onClick={() => setFolderModal(null)}
        >
          <form
            onSubmit={handleSubmitFolderModal}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">
                {folderModal.mode === "create" ? "新規フォルダ作成" : "フォルダ編集"}
              </h2>
              <button
                type="button"
                onClick={() => setFolderModal(null)}
                aria-label="閉じる"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  フォルダ名
                </label>
                <input
                  type="text"
                  required
                  maxLength={255}
                  value={folderNameInput}
                  onChange={(e) => setFolderNameInput(e.target.value)}
                  placeholder="例: 設計資料"
                  aria-label="フォルダ名"
                  autoFocus
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  親フォルダ
                </label>
                <select
                  value={folderParentInput}
                  onChange={(e) => setFolderParentInput(e.target.value)}
                  aria-label="親フォルダ"
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                >
                  <option value="">ルート（最上位）</option>
                  {folderSelectOptions.map((opt) => (
                    <option key={opt.id} value={String(opt.id)}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setFolderModal(null)}
                className="rounded-lg border border-slate-300 px-4 py-1.5 text-sm text-slate-700 hover:bg-slate-50"
              >
                キャンセル
              </button>
              <button
                type="submit"
                disabled={savingFolder || !folderNameInput.trim()}
                className="rounded-lg bg-slate-900 px-4 py-1.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {savingFolder ? "保存中..." : "保存"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* File Upload Modal */}
      {uploadModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="ファイルアップロード"
          onClick={() => {
            if (!uploadingFile) setUploadModalOpen(false);
          }}
        >
          <form
            onSubmit={handleSubmitUpload}
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[90vh] w-full max-w-xl flex-col rounded-2xl bg-white shadow-xl overflow-hidden"
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <h2 className="text-base font-bold text-slate-900">ファイルアップロード</h2>
              <button
                type="button"
                disabled={uploadingFile}
                onClick={() => setUploadModalOpen(false)}
                aria-label="閉じる"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  アップロードファイル <span className="text-red-500">*</span>
                </label>
                <input
                  type="file"
                  required
                  aria-label="アップロードファイル"
                  onChange={(e) => setUploadFileInput(e.target.files?.[0] ?? null)}
                  className="block w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-700 file:mr-3 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-1 file:text-xs file:font-semibold file:text-slate-700 hover:file:bg-slate-200"
                />
                {uploadFileInput && (
                  <p className="mt-1 text-xs text-slate-500">
                    選択中: {uploadFileInput.name} ({(uploadFileInput.size / 1024).toFixed(1)} KB)
                  </p>
                )}
                <p className="mt-1 text-[11px] text-slate-400">
                  ※ 同じフォルダに同一ファイル名の別内容ファイルがある場合、旧ファイルは過去バージョンとして履歴に保存され、新規ファイルが最新版になります。
                </p>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  関連付けるフォルダ
                </label>
                <select
                  value={uploadFolderInput}
                  onChange={(e) => setUploadFolderInput(e.target.value)}
                  aria-label="関連付けるフォルダ"
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                >
                  <option value="">ルート（未分類）</option>
                  {allFolderSelectOptions.map((opt) => (
                    <option key={opt.id} value={String(opt.id)}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <MarkdownEditor
                label="説明（Markdown 対応）"
                value={uploadDescInput}
                onChange={setUploadDescInput}
                placeholder="このファイルの概要や用途を記述できます（任意）"
                rows={4}
                tabOrder={["write", "preview", "split"]}
                defaultMode="write"
              />
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-200 px-6 py-4">
              <button
                type="button"
                disabled={uploadingFile}
                onClick={() => setUploadModalOpen(false)}
                className="rounded-lg border border-slate-300 px-4 py-1.5 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                キャンセル
              </button>
              <button
                type="submit"
                disabled={uploadingFile || !uploadFileInput}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
              >
                <Upload className="h-4 w-4" aria-hidden="true" />
                {uploadingFile ? "アップロード中..." : "アップロード"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* File Detail & Description Edit Modal */}
      {(selectedDetail || loadingDetail) && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="ファイル詳細"
          onClick={() => {
            if (!loadingDetail) setSelectedDetail(null);
          }}
        >
          <div
            className="flex max-h-[90vh] w-full max-w-3xl flex-col rounded-2xl bg-white shadow-xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <div className="min-w-0 flex-1 pr-3">
                <h2 className="truncate text-lg font-bold text-slate-900">
                  {selectedDetail ? selectedDetail.original_filename : "読み込み中..."}
                </h2>
                {selectedDetail && (
                  <p className="mt-0.5 text-xs text-slate-500">
                    v{selectedDetail.current_version ?? 1} ・ {selectedDetail.content_type} ・{" "}
                    {(selectedDetail.file_size / 1024).toFixed(1)} KB ・ アップロード:{" "}
                    {formatJstDateTime(selectedDetail.created_at)}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSelectedDetail(null)}
                aria-label="閉じる"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {loadingDetail || !selectedDetail ? (
              <div className="p-8 text-center text-sm text-slate-400">読み込み中...</div>
            ) : (
              <div className="flex-1 overflow-y-auto p-6 space-y-6">
                {/* Metadata & Actions */}
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 px-4 py-3 text-xs text-slate-600">
                  <div className="flex items-center gap-2 font-mono min-w-0">
                    <span className="font-sans font-semibold text-slate-700">SHA-256:</span>
                    <span className="truncate">{selectedDetail.sha256_hash}</span>
                    <button
                      type="button"
                      onClick={() => navigator.clipboard?.writeText(selectedDetail.sha256_hash)}
                      aria-label="ハッシュをコピー"
                      className="rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setVersionHistoryFile(selectedDetail)}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                    >
                      <History className="h-3.5 w-3.5" aria-hidden="true" />
                      履歴・差分
                      {(selectedDetail.version_count ?? 0) > 0 && (
                        <span className="rounded-full bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-800">
                          {selectedDetail.version_count}
                        </span>
                      )}
                    </button>
                    <a
                      href={api.getFileDownloadUrl(
                        selectedDetail.id,
                        selectedDetail.original_filename,
                      )}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700"
                    >
                      <Download className="h-3.5 w-3.5" />
                      ダウンロード
                    </a>
                  </div>
                </div>

                {/* Folder & Description Editor */}
                <form onSubmit={handleSaveDescription} className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">
                      所属フォルダ
                    </label>
                    <select
                      value={editFolderId}
                      onChange={(e) => setEditFolderId(e.target.value)}
                      aria-label="所属フォルダ"
                      className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                    >
                      <option value="">ルート（未分類）</option>
                      {allFolderSelectOptions.map((opt) => (
                        <option key={opt.id} value={String(opt.id)}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <MarkdownEditor
                    key={selectedDetail.id}
                    label="ファイルの説明（Markdown 対応）"
                    value={editDesc}
                    onChange={setEditDesc}
                    placeholder="このファイルの概要や用途を Markdown 形式で記述できます"
                    rows={6}
                    tabOrder={["preview", "write", "split"]}
                    defaultMode="preview"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => void handleDeleteFile(selectedDetail)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 px-3 py-1.5 text-sm font-medium text-red-600 hover:bg-red-50"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                      ファイルを削除
                    </button>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedDetail(null)}
                        className="rounded-lg border border-slate-300 px-4 py-1.5 text-sm text-slate-700 hover:bg-slate-50"
                      >
                        閉じる
                      </button>
                      <button
                        type="submit"
                        disabled={savingDesc}
                        className="rounded-lg bg-blue-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                      >
                        {savingDesc ? "保存中..." : "変更を保存"}
                      </button>
                    </div>
                  </div>
                </form>

                {/* References Section */}
                <section className="border-t border-slate-200 pt-5 space-y-2.5">
                  <h3 className="text-sm font-bold text-slate-900">
                    参照元タスク・作業項目 ({selectedDetail.references.length} 件)
                  </h3>
                  {selectedDetail.references.length === 0 ? (
                    <p className="text-xs text-slate-400">
                      現在このファイルを参照しているタスク・作業項目はありません。
                    </p>
                  ) : (
                    <ul className="space-y-2">
                      {selectedDetail.references.map((ref) => {
                        const targetType = ref.target_type ?? "work_item";
                        const refKey = `${targetType}-${ref.attachment_id}`;
                        const isEditingRef = editingRefKey === refKey;
                        return (
                          <li
                            key={refKey}
                            className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs space-y-2"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <Link
                                to={`/tasks/${ref.task_id}`}
                                onClick={() => setSelectedDetail(null)}
                                className="inline-flex items-center gap-1 font-semibold text-blue-700 hover:underline"
                              >
                                {ref.work_item_title
                                  ? `${ref.task_title} → ${ref.work_item_title}`
                                  : `${ref.task_title}（タスク添付）`}
                                <ExternalLink className="h-3 w-3" />
                              </Link>
                              {!isEditingRef && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingRefKey(refKey);
                                    setEditingRefDesc(ref.description);
                                  }}
                                  className="rounded-md border border-slate-300 bg-white px-2 py-0.5 text-xs font-medium text-slate-600 hover:bg-slate-100"
                                >
                                  説明編集
                                </button>
                              )}
                            </div>

                            {isEditingRef ? (
                              <div className="space-y-2">
                                <MarkdownEditor
                                  label="添付先での説明（Markdown 対応）"
                                  value={editingRefDesc}
                                  onChange={setEditingRefDesc}
                                  rows={3}
                                  tabOrder={["preview", "write", "split"]}
                                  defaultMode="write"
                                />
                                <div className="flex justify-end gap-2">
                                  <button
                                    type="button"
                                    onClick={() => setEditingRefKey(null)}
                                    disabled={savingRef}
                                    className="rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs text-slate-600 hover:bg-slate-50 disabled:opacity-50"
                                  >
                                    キャンセル
                                  </button>
                                  <button
                                    type="button"
                                    disabled={savingRef}
                                    onClick={() =>
                                      void handleSaveReferenceDescription(
                                        targetType,
                                        ref.attachment_id,
                                      )
                                    }
                                    className="rounded-lg bg-blue-600 px-3 py-1 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                                  >
                                    {savingRef ? "保存中..." : "保存"}
                                  </button>
                                </div>
                              </div>
                            ) : ref.description.trim() ? (
                              <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
                                <MarkdownView content={ref.description} />
                              </div>
                            ) : (
                              <div className="text-slate-400">説明なし</div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Force Delete File Confirm Modal */}
      {forceTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl space-y-4">
            <h2 className="text-base font-bold text-red-700">参照中ファイルの削除確認</h2>
            <p className="text-sm text-slate-600">
              「{forceTarget.original_filename}」は現在{" "}
              <strong>{forceTarget.reference_count} 件</strong> のタスクまたは作業項目から参照されています。
              削除するとすべての添付リンクが解除され、ファイルはゴミ箱へ移動します（
              {TRASH_RETENTION_DAYS}日間保持され、復元できます）。
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setForceTarget(null)}
                className="rounded-lg border border-slate-300 px-4 py-1.5 text-sm"
              >
                キャンセル
              </button>
              <button
                type="button"
                onClick={async () => {
                  await api.deleteFile(forceTarget.id, true);
                  if (selectedDetail?.id === forceTarget.id) setSelectedDetail(null);
                  setForceTarget(null);
                  setNotice("参照リンクを解除し、ファイルをゴミ箱へ移動しました。");
                  await Promise.all([loadFilesAndFolders(), loadTrash()]);
                }}
                className="rounded-lg bg-red-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-red-700"
              >
                リンク解除してゴミ箱へ移動
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Right-click Context Menu for File Rows */}
      {contextMenu && (
        <div
          role="menu"
          aria-label="ファイル操作メニュー"
          onMouseDown={(e) => e.stopPropagation()}
          style={{ top: contextMenu.y, left: contextMenu.x }}
          className="fixed z-50 min-w-[200px] rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const targetIds = contextMenu.targetFileIds;
              setContextMenu(null);
              setBulkTargetFolderId(typeof selectedScope === "number" ? String(selectedScope) : "");
              setBulkMoveModalFileIds(targetIds);
            }}
            className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-blue-50 hover:text-blue-700 focus-visible:bg-blue-50 focus-visible:outline-none"
          >
            <FolderInput className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              フォルダへ移動
              {contextMenu.targetFileIds.length > 1
                ? ` (${contextMenu.targetFileIds.length} 件)`
                : ""}
            </span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const targetIds = contextMenu.targetFileIds;
              setContextMenu(null);
              void handleBulkTrashFiles(targetIds);
            }}
            className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-rose-600 hover:bg-rose-50 hover:text-rose-700 focus-visible:bg-rose-50 focus-visible:outline-none"
          >
            <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              ゴミ箱へ移動
              {contextMenu.targetFileIds.length > 1
                ? ` (${contextMenu.targetFileIds.length} 件)`
                : ""}
            </span>
          </button>
          {selectedFileIds.size > 0 && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setSelectedFileIds(new Set());
                setContextMenu(null);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-700 focus-visible:bg-slate-100 focus-visible:outline-none"
            >
              <X className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>選択をすべて解除</span>
            </button>
          )}
        </div>
      )}

      {/* Bulk / Single File Move Destination Modal */}
      {bulkMoveModalFileIds && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="フォルダへ移動"
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (bulkMoving) return;
              const targetFolderId =
                bulkTargetFolderId === "" ? null : Number(bulkTargetFolderId);
              await handleBulkMoveFiles(bulkMoveModalFileIds, targetFolderId);
              setBulkMoveModalFileIds(null);
            }}
            className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl space-y-4"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 space-y-0.5">
                <h2 className="text-base font-bold text-slate-900">フォルダへ移動</h2>
                <p className="truncate text-xs text-slate-500">
                  {bulkMoveModalFileIds.length === 1
                    ? (files.find((f) => f.id === bulkMoveModalFileIds[0])?.original_filename ??
                      "1 件のファイル")
                    : `${bulkMoveModalFileIds.length} 件のファイルを移動`}
                </p>
              </div>
              <button
                type="button"
                disabled={bulkMoving}
                onClick={() => setBulkMoveModalFileIds(null)}
                aria-label="閉じる"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                移動先フォルダ
              </label>
              <select
                aria-label="移動先フォルダ"
                value={bulkTargetFolderId}
                onChange={(e) => setBulkTargetFolderId(e.target.value)}
                disabled={bulkMoving}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-blue-500 focus:outline-none"
              >
                <option value="">ルート（未分類）</option>
                {allFolderSelectOptions.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={bulkMoving}
                onClick={() => setBulkMoveModalFileIds(null)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                キャンセル
              </button>
              <button
                type="submit"
                disabled={bulkMoving}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-40"
              >
                <FolderInput className="h-4 w-4" aria-hidden="true" />
                {bulkMoving ? "移動中..." : "移動"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Force Delete Multiple Files Confirm Modal */}
      {forceBulkFilesTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="参照中ファイルを含む複数ファイルの削除確認"
        >
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl space-y-4">
            <h2 className="text-base font-bold text-red-700">
              参照中ファイルを含む複数ファイルの削除確認
            </h2>
            <p className="text-sm text-slate-600">
              選択した <strong>{forceBulkFilesTarget.length} 件</strong> のファイルのうち、{" "}
              <strong>
                {forceBulkFilesTarget.filter((f) => f.reference_count > 0).length} 件
              </strong>{" "}
              はタスクまたは作業項目から参照されています。
              ゴミ箱へ移動するとそれらの添付リンクが解除されます（{TRASH_RETENTION_DAYS}
              日間保持され、復元できます）。よろしいですか？
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setForceBulkFilesTarget(null)}
                className="rounded-lg border border-slate-300 px-4 py-1.5 text-sm"
              >
                キャンセル
              </button>
              <button
                type="button"
                onClick={async () => {
                  const targets = forceBulkFilesTarget;
                  setForceBulkFilesTarget(null);
                  await executeBulkTrashFiles(targets, true);
                }}
                className="rounded-lg bg-red-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-red-700"
              >
                リンク解除してゴミ箱へ移動
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Force Delete Folder Confirm Modal */}
      {forceFolderTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl space-y-4">
            <h2 className="text-base font-bold text-red-700">参照中ファイルを含むフォルダの削除確認</h2>
            <p className="text-sm text-slate-600">
              フォルダ「{forceFolderTarget.folder.name}」の配下には、タスクまたは作業項目から参照されているファイルが{" "}
              <strong>{forceFolderTarget.inUseFileCount} 件</strong> 含まれています。
              削除するとすべての添付リンクが解除され、フォルダと配下のファイルはゴミ箱へ移動します（
              {TRASH_RETENTION_DAYS}日間保持され、復元できます）。
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setForceFolderTarget(null)}
                className="rounded-lg border border-slate-300 px-4 py-1.5 text-sm"
              >
                キャンセル
              </button>
              <button
                type="button"
                onClick={async () => {
                  await api.deleteFileFolder(forceFolderTarget.folder.id, true);
                  setForceFolderTarget(null);
                  setNotice(
                    `参照リンクを解除し、フォルダ「${forceFolderTarget.folder.name}」をゴミ箱へ移動しました。`,
                  );
                  await Promise.all([loadFilesAndFolders(), loadTrash()]);
                }}
                className="rounded-lg bg-red-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-red-700"
              >
                リンク解除してゴミ箱へ移動
              </button>
            </div>
          </div>
        </div>
      )}
      {versionHistoryFile && (
        <FileVersionHistoryModal
          file={versionHistoryFile}
          onClose={() => setVersionHistoryFile(null)}
          onRestored={async (restored, versionNumber) => {
            if (selectedDetail?.id === restored.id) {
              setSelectedDetail(restored);
              setEditDesc(restored.description);
              setEditFolderId(restored.folder_id === null ? "" : String(restored.folder_id));
            }
            setNotice(
              `「${restored.original_filename}」を v${versionNumber} の内容に復元しました（最新版: v${restored.current_version ?? 1}）。`,
            );
            await loadFilesAndFolders();
          }}
        />
      )}
    </div>
  );
}
