import {
  ArrowUp,
  ChevronDown,
  ChevronRight,
  FileText,
  Folder,
  FolderOpen,
  FolderSearch,
  Search,
  X,
} from "lucide-react";
import { useEffect, useId, useMemo, useState } from "react";
import type { FileFolder, StoredFile } from "../types/api";
import { formatJstDateTime } from "../utils/datetime";
import {
  buildFileTree,
  filterStoredFiles,
  getFileDisplayPath,
  getFileFolderAncestors,
  getFileFolderPathLabel,
  type FileFolderTreeNode,
} from "../utils/fileTree";

function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${(bytes / 1024).toFixed(1)} KB`;
}

export interface FilePickerModalProps {
  open: boolean;
  files: StoredFile[];
  folders: FileFolder[];
  selectedFileId: number | null;
  loading?: boolean;
  title?: string;
  onSelect: (file: StoredFile) => void;
  onClose: () => void;
}

export function FilePickerModal({
  open,
  files,
  folders,
  selectedFileId,
  loading = false,
  title = "アップロード済みファイルを選択",
  onSelect,
  onClose,
}: FilePickerModalProps) {
  const titleId = useId();
  const [currentFolderId, setCurrentFolderId] = useState<number | null>(null);
  const [draftFileId, setDraftFileId] = useState<number | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [scopeCurrentFolder, setScopeCurrentFolder] = useState(false);
  const [expandedFolderIds, setExpandedFolderIds] = useState<Set<number>>(new Set());

  const tree = useMemo(() => buildFileTree(folders, files), [folders, files]);
  const fileById = useMemo(() => new Map<number, StoredFile>(files.map((f) => [f.id, f])), [files]);
  const folderById = useMemo(
    () => new Map<number, FileFolder>(folders.map((f) => [f.id, f])),
    [folders],
  );

  // Build quick lookup from folderId -> node
  const nodeByFolderId = useMemo(() => {
    const map = new Map<number, FileFolderTreeNode>();
    const walk = (nodes: FileFolderTreeNode[]) => {
      for (const node of nodes) {
        map.set(node.folder.id, node);
        walk(node.folders);
      }
    };
    walk(tree.folders);
    return map;
  }, [tree]);

  // Initialize selection and folder position whenever dialog opens
  useEffect(() => {
    if (!open) return;
    setSearchQuery("");
    setScopeCurrentFolder(false);
    const initialFile = selectedFileId !== null ? fileById.get(selectedFileId) ?? null : null;
    const initialFolderId =
      initialFile && initialFile.folder_id !== null && folderById.has(initialFile.folder_id)
        ? initialFile.folder_id
        : null;
    setCurrentFolderId(initialFolderId);
    setDraftFileId(initialFile ? initialFile.id : null);

    // Expand all top-level folders plus ancestors of the initial folder
    const nextExpanded = new Set<number>();
    for (const rootFolder of tree.folders) {
      nextExpanded.add(rootFolder.folder.id);
    }
    if (initialFolderId !== null) {
      for (const ancestor of getFileFolderAncestors(initialFolderId, folders)) {
        nextExpanded.add(ancestor.id);
      }
    }
    setExpandedFolderIds(nextExpanded);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Close on Escape key
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  const ancestors = useMemo(
    () => getFileFolderAncestors(currentFolderId, folders),
    [currentFolderId, folders],
  );

  const currentFolder = currentFolderId !== null ? folderById.get(currentFolderId) ?? null : null;
  const parentFolderId =
    currentFolder && currentFolder.parent_id !== null && folderById.has(currentFolder.parent_id)
      ? currentFolder.parent_id
      : null;

  const isSearching = searchQuery.trim().length > 0;

  const currentSubfolders: FileFolderTreeNode[] = useMemo(() => {
    if (currentFolderId === null) return tree.folders;
    return nodeByFolderId.get(currentFolderId)?.folders ?? [];
  }, [currentFolderId, tree, nodeByFolderId]);

  const currentDirectFiles: StoredFile[] = useMemo(() => {
    const list =
      currentFolderId === null
        ? tree.files
        : (nodeByFolderId.get(currentFolderId)?.files ?? []);
    return [...list].sort(
      (a, b) => a.original_filename.localeCompare(b.original_filename, "ja") || a.id - b.id,
    );
  }, [currentFolderId, tree, nodeByFolderId]);

  const searchResults: StoredFile[] = useMemo(() => {
    if (!isSearching) return [];
    const matched = filterStoredFiles(files, folders, searchQuery, {
      scopeFolderId: scopeCurrentFolder ? currentFolderId : null,
    });
    return [...matched].sort(
      (a, b) => a.original_filename.localeCompare(b.original_filename, "ja") || a.id - b.id,
    );
  }, [isSearching, files, folders, searchQuery, scopeCurrentFolder, currentFolderId]);

  const draftFile = draftFileId !== null ? fileById.get(draftFileId) ?? null : null;

  if (!open) return null;

  const navigateToFolder = (folderId: number | null) => {
    setCurrentFolderId(folderId);
    setSearchQuery("");
    if (folderId === null) {
      setScopeCurrentFolder(false);
    } else {
      setExpandedFolderIds((prev) => {
        const next = new Set(prev);
        for (const anc of getFileFolderAncestors(folderId, folders)) {
          next.add(anc.id);
        }
        return next;
      });
    }
  };

  const toggleExpand = (folderId: number) => {
    setExpandedFolderIds((prev) => {
      const next = new Set(prev);
      if (next.has(folderId)) {
        next.delete(folderId);
      } else {
        next.add(folderId);
      }
      return next;
    });
  };

  const renderTreeNodes = (nodes: FileFolderTreeNode[], depth: number) =>
    nodes.map((node) => {
      const isExpanded = expandedFolderIds.has(node.folder.id);
      const isActive = currentFolderId === node.folder.id && !isSearching;
      const hasChildren = node.folders.length > 0;
      return (
        <div key={node.folder.id}>
          <div
            className={`flex items-center gap-1 rounded-md px-1.5 py-1 text-xs transition-colors ${
              isActive
                ? "bg-blue-100 font-semibold text-blue-800"
                : "text-slate-700 hover:bg-slate-200/70"
            }`}
            style={{ paddingLeft: `${depth * 14 + 6}px` }}
          >
            {hasChildren ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  toggleExpand(node.folder.id);
                }}
                aria-label={isExpanded ? `${node.folder.name}を折りたたむ` : `${node.folder.name}を展開`}
                className="flex h-4 w-4 shrink-0 items-center justify-center rounded text-slate-400 hover:bg-slate-300/60 hover:text-slate-700"
              >
                {isExpanded ? (
                  <ChevronDown className="h-3 w-3" />
                ) : (
                  <ChevronRight className="h-3 w-3" />
                )}
              </button>
            ) : (
              <span className="inline-block h-4 w-4 shrink-0" />
            )}
            <button
              type="button"
              onClick={() => navigateToFolder(node.folder.id)}
              className="flex min-w-0 flex-1 items-center gap-1.5 text-left focus-visible:outline-none"
            >
              {isActive ? (
                <FolderOpen className="h-3.5 w-3.5 shrink-0 text-amber-500" />
              ) : (
                <Folder className="h-3.5 w-3.5 shrink-0 text-amber-500" />
              )}
              <span className="truncate">{node.folder.name}</span>
              <span className="ml-auto shrink-0 rounded-full bg-slate-200/80 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                {node.totalFileCount}
              </span>
            </button>
          </div>
          {hasChildren && isExpanded && renderTreeNodes(node.folders, depth + 1)}
        </div>
      );
    });

  const displayedFiles = isSearching ? searchResults : currentDirectFiles;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/50 p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={onClose}
    >
      <div
        className="flex h-[min(82vh,640px)] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <header className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-3">
          <div className="flex items-center gap-2 min-w-0">
            <FolderSearch className="h-4 w-4 shrink-0 text-blue-600" />
            <h2 id={titleId} className="truncate text-sm font-semibold text-slate-900">
              {title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="rounded-lg p-1 text-slate-500 hover:bg-slate-200/70 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        {/* Address bar & search bar */}
        <div className="flex flex-col gap-2 border-b border-slate-200 bg-white px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            <button
              type="button"
              disabled={currentFolderId === null}
              onClick={() => navigateToFolder(parentFolderId)}
              aria-label="上のフォルダへ"
              title="上のフォルダへ"
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-300 bg-white text-slate-600 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            >
              <ArrowUp className="h-3.5 w-3.5" />
            </button>
            <nav
              aria-label="フォルダ階層"
              className="flex min-w-0 flex-1 flex-wrap items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs"
            >
              <button
                type="button"
                onClick={() => navigateToFolder(null)}
                className={`rounded px-1 py-0.5 hover:bg-slate-200/70 ${
                  currentFolderId === null && !isSearching
                    ? "font-semibold text-blue-700"
                    : "text-slate-600"
                }`}
              >
                ルート
              </button>
              {ancestors.map((folder, index) => {
                const isLast = index === ancestors.length - 1;
                return (
                  <span key={folder.id} className="inline-flex items-center gap-1">
                    <ChevronRight className="h-3 w-3 text-slate-400" />
                    <button
                      type="button"
                      onClick={() => navigateToFolder(folder.id)}
                      className={`rounded px-1 py-0.5 hover:bg-slate-200/70 ${
                        isLast && !isSearching
                          ? "font-semibold text-blue-700"
                          : "text-slate-600"
                      }`}
                    >
                      {folder.name}
                    </button>
                  </span>
                );
              })}
            </nav>
          </div>

          <div className="relative w-full sm:w-64 shrink-0">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              aria-label="ファイルを検索"
              placeholder="ファイル名・説明・フォルダで検索..."
              className="w-full rounded-md border border-slate-300 bg-white py-1.5 pl-8 pr-7 text-xs text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="検索をクリア"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Main 2-pane explorer body */}
        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          {/* Left pane: Folder tree */}
          <aside
            aria-label="フォルダツリー"
            className="max-h-40 shrink-0 overflow-y-auto border-b border-slate-200 bg-slate-50/80 p-2 md:max-h-none md:w-60 md:border-b-0 md:border-r"
          >
            <div className="mb-1 px-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
              フォルダ
            </div>
            <button
              type="button"
              onClick={() => navigateToFolder(null)}
              className={`flex w-full items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-xs transition-colors ${
                currentFolderId === null && !isSearching
                  ? "bg-blue-100 font-semibold text-blue-800"
                  : "text-slate-700 hover:bg-slate-200/70"
              }`}
            >
              {currentFolderId === null && !isSearching ? (
                <FolderOpen className="h-3.5 w-3.5 shrink-0 text-amber-500" />
              ) : (
                <Folder className="h-3.5 w-3.5 shrink-0 text-amber-500" />
              )}
              <span className="truncate">ルート（トップ直下）</span>
              <span className="ml-auto shrink-0 rounded-full bg-slate-200/80 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                {files.length}
              </span>
            </button>
            <div className="mt-1 space-y-0.5">{renderTreeNodes(tree.folders, 0)}</div>
          </aside>

          {/* Right pane: Subfolders & files */}
          <section aria-label="ファイル一覧" className="min-h-0 flex-1 overflow-y-auto p-3">
            {loading ? (
              <div className="flex h-full items-center justify-center text-xs text-slate-500">
                読み込み中...
              </div>
            ) : (
              <div className="space-y-2">
                {isSearching && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-100 bg-blue-50/70 px-3 py-1.5 text-xs text-blue-800">
                    <span>
                      検索結果: <strong>{searchResults.length}</strong> 件
                      {scopeCurrentFolder && currentFolder
                        ? `（「${currentFolder.name}」配下）`
                        : "（全フォルダ）"}
                    </span>
                    {currentFolder && (
                      <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-slate-700">
                        <input
                          type="checkbox"
                          checked={scopeCurrentFolder}
                          onChange={(e) => setScopeCurrentFolder(e.target.checked)}
                          className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                        />
                        <span>このフォルダ配下のみ</span>
                      </label>
                    )}
                  </div>
                )}

                {!isSearching && currentSubfolders.length > 0 && (
                  <div className="space-y-1">
                    <div className="px-1 text-[11px] font-semibold text-slate-400">
                      サブフォルダ ({currentSubfolders.length})
                    </div>
                    <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
                      {currentSubfolders.map((sub) => (
                        <li key={sub.folder.id}>
                          <button
                            type="button"
                            onClick={() => navigateToFolder(sub.folder.id)}
                            className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-xs text-slate-800 hover:bg-slate-50 focus-visible:bg-blue-50 focus-visible:outline-none"
                          >
                            <Folder className="h-4 w-4 shrink-0 text-amber-500" />
                            <span className="min-w-0 flex-1 truncate font-medium">
                              {sub.folder.name}
                            </span>
                            <span className="shrink-0 text-[11px] text-slate-400">
                              {sub.totalFileCount} 件
                            </span>
                            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="space-y-1">
                  {!isSearching && (
                    <div className="px-1 text-[11px] font-semibold text-slate-400">
                      ファイル ({displayedFiles.length})
                    </div>
                  )}

                  {displayedFiles.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-slate-200 py-10 text-center text-xs text-slate-400">
                      {isSearching
                        ? "検索条件に一致するファイルが見つかりません。"
                        : currentSubfolders.length > 0
                          ? "このフォルダ直下にファイルはありません。サブフォルダを開いてください。"
                          : "このフォルダにファイルはありません。"}
                    </div>
                  ) : (
                    <ul className="space-y-1">
                      {displayedFiles.map((file) => {
                        const isSelected = draftFileId === file.id;
                        const folderLabel = getFileFolderPathLabel(file.folder_id, folders, "ルート");
                        return (
                          <li key={file.id}>
                            <button
                              type="button"
                              onClick={() => setDraftFileId(file.id)}
                              onDoubleClick={() => onSelect(file)}
                              aria-pressed={isSelected}
                              className={`flex w-full items-start gap-2.5 rounded-lg border px-3 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                                isSelected
                                  ? "border-blue-400 bg-blue-50 ring-1 ring-blue-300"
                                  : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50"
                              }`}
                            >
                              <FileText
                                className={`mt-0.5 h-4 w-4 shrink-0 ${
                                  isSelected ? "text-blue-600" : "text-slate-400"
                                }`}
                              />
                              <div className="min-w-0 flex-1 space-y-0.5">
                                <div className="flex flex-wrap items-baseline justify-between gap-2">
                                  <span className="truncate text-xs font-medium text-slate-900">
                                    {file.original_filename}
                                  </span>
                                  <span className="shrink-0 text-[11px] text-slate-400">
                                    {formatFileSize(file.file_size)}
                                  </span>
                                </div>
                                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-slate-500">
                                  {isSearching && (
                                    <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                                      <Folder className="h-2.5 w-2.5 text-amber-500" />
                                      {folderLabel}
                                    </span>
                                  )}
                                  <span>{formatJstDateTime(file.created_at)}</span>
                                  <span className="font-mono text-[10px] text-slate-400">
                                    {file.sha256_hash.slice(0, 8)}...
                                  </span>
                                </div>
                                {file.description.trim() && (
                                  <p className="truncate text-[11px] text-slate-500">
                                    {file.description}
                                  </p>
                                )}
                              </div>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </div>
            )}
          </section>
        </div>

        {/* Footer */}
        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-4 py-3">
          <div className="min-w-0 flex-1 truncate text-xs text-slate-600">
            {draftFile ? (
              <span>
                選択中:{" "}
                <strong className="font-semibold text-slate-900">
                  {getFileDisplayPath(draftFile, folders)}
                </strong>
              </span>
            ) : (
              <span className="text-slate-400">
                ファイルをクリックして選択（ダブルクリックで即決定）
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            >
              キャンセル
            </button>
            <button
              type="button"
              disabled={!draftFile}
              onClick={() => {
                if (draftFile) onSelect(draftFile);
              }}
              className="rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            >
              このファイルを選択
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}

export interface FilePickerFieldProps {
  files: StoredFile[];
  folders: FileFolder[];
  selectedFileId: string;
  onChange: (fileId: string) => void;
  onOpenPicker?: () => void;
  loading?: boolean;
  ariaLabel?: string;
}

export function FilePickerField({
  files,
  folders,
  selectedFileId,
  onChange,
  onOpenPicker,
  loading = false,
  ariaLabel = "既存ファイル選択",
}: FilePickerFieldProps) {
  const [open, setOpen] = useState(false);

  const numericId = selectedFileId ? Number(selectedFileId) : null;
  const selectedFile = useMemo(
    () => (numericId !== null ? files.find((f) => f.id === numericId) ?? null : null),
    [files, numericId],
  );

  const handleOpen = () => {
    onOpenPicker?.();
    setOpen(true);
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5">
        {selectedFile ? (
          <>
            <FileText className="h-4 w-4 shrink-0 text-blue-600" />
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-medium text-slate-900">
                {selectedFile.original_filename}
              </div>
              <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-slate-500">
                <span className="inline-flex items-center gap-1">
                  <Folder className="h-3 w-3 text-amber-500" />
                  {getFileFolderPathLabel(selectedFile.folder_id, folders, "ルート")}
                </span>
                <span>{formatFileSize(selectedFile.file_size)}</span>
                <span className="font-mono text-[10px] text-slate-400">
                  {selectedFile.sha256_hash.slice(0, 8)}...
                </span>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={handleOpen}
                aria-label={ariaLabel}
                className="rounded-md border border-slate-300 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
              >
                変更
              </button>
              <button
                type="button"
                onClick={() => onChange("")}
                aria-label="選択をクリア"
                className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </>
        ) : (
          <button
            type="button"
            onClick={handleOpen}
            aria-label={ariaLabel}
            className="flex w-full items-center justify-between gap-2 text-left text-xs text-slate-600 hover:text-slate-900 focus-visible:outline-none"
          >
            <span className="inline-flex items-center gap-1.5">
              <FolderSearch className="h-4 w-4 shrink-0 text-blue-600" />
              <span>フォルダからファイルを選択...</span>
            </span>
            <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-500">
              {files.length} 件
            </span>
          </button>
        )}
      </div>

      <FilePickerModal
        open={open}
        files={files}
        folders={folders}
        selectedFileId={numericId}
        loading={loading}
        onSelect={(file) => {
          onChange(String(file.id));
          setOpen(false);
        }}
        onClose={() => setOpen(false)}
      />
    </>
  );
}
