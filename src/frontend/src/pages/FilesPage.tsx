import {
  Copy,
  Download,
  ExternalLink,
  FileText,
  RotateCcw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, ApiError } from "../api/client";
import { MarkdownEditor } from "../components/MarkdownEditor";
import { MarkdownView } from "../components/MarkdownView";
import type { StoredFile, StoredFileDetail, TrashedFile } from "../types/api";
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

export function FilesPage() {
  const [activeTab, setActiveTab] = useState<"files" | "trash">("files");
  const [files, setFiles] = useState<StoredFile[]>([]);
  const [trashedFiles, setTrashedFiles] = useState<TrashedFile[]>([]);
  const [loadingTrash, setLoadingTrash] = useState(false);
  const [selectedTrashIds, setSelectedTrashIds] = useState<Set<number>>(new Set());
  const [q, setQ] = useState("");
  const [mime, setMime] = useState("");
  const [orphansOnly, setOrphansOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [forceTarget, setForceTarget] = useState<StoredFile | null>(null);

  // Detail modal state
  const [selectedDetail, setSelectedDetail] = useState<StoredFileDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [editDesc, setEditDesc] = useState("");
  const [savingDesc, setSavingDesc] = useState(false);
  const [editingRefKey, setEditingRefKey] = useState<string | null>(null);
  const [editingRefDesc, setEditingRefDesc] = useState("");
  const [savingRef, setSavingRef] = useState(false);

  // Hover preview popover state
  const [hoverPreview, setHoverPreview] = useState<HoverPreviewState | null>(null);

  const loadFiles = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.listFiles({
        q: q || undefined,
        content_type: mime || undefined,
        orphans_only: orphansOnly,
      });
      setFiles(data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "ファイル一覧の取得に失敗しました。");
    } finally {
      setLoading(false);
    }
  }, [q, mime, orphansOnly]);

  const loadTrash = useCallback(async () => {
    setLoadingTrash(true);
    try {
      const data = await api.listTrashedFiles();
      setTrashedFiles(data);
      setSelectedTrashIds((prev) => {
        const valid = new Set(data.map((item) => item.id));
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
    void loadFiles();
  }, [loadFiles]);

  useEffect(() => {
    void loadTrash();
  }, [loadTrash]);

  const openDetailModal = async (fileId: number) => {
    setHoverPreview(null);
    setEditingRefKey(null);
    setLoadingDetail(true);
    setError(null);
    try {
      const detail = await api.getFileDetail(fileId);
      setSelectedDetail(detail);
      setEditDesc(detail.description);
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
    try {
      const updated = await api.updateFile(selectedDetail.id, { description: editDesc });
      setSelectedDetail(updated);
      setFiles((prev) =>
        prev.map((f) => (f.id === updated.id ? { ...f, description: updated.description } : f)),
      );
      setNotice(`「${updated.original_filename}」の説明を保存しました。`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "説明の保存に失敗しました。");
    } finally {
      setSavingDesc(false);
    }
  };

  const showHoverPreview = (e: React.MouseEvent<HTMLElement> | React.FocusEvent<HTMLElement>, file: StoredFile) => {
    if (!file.description.trim()) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const maxLeft = Math.max(16, window.innerWidth - 420);
    setHoverPreview({
      file,
      top: Math.min(rect.bottom + 8, window.innerHeight - 220),
      left: Math.min(rect.left, maxLeft),
    });
  };

  const handleCleanupOrphans = async () => {
    if (
      !window.confirm(
        `参照数が 0 の未参照ファイルをすべてゴミ箱へ移動しますか？（${TRASH_RETENTION_DAYS}日間保持され、復元できます）`,
      )
    )
      return;
    setError(null);
    const res = await api.cleanupOrphanFiles();
    setNotice(
      `${res.deleted_count} 件の未使用ファイルをゴミ箱へ移動しました（${TRASH_RETENTION_DAYS}日後に自動完全削除）。`,
    );
    await Promise.all([loadFiles(), loadTrash()]);
  };

  const handleDelete = async (f: StoredFile) => {
    setError(null);
    if (f.reference_count > 0) {
      setForceTarget(f);
      return;
    }
    if (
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
      await Promise.all([loadFiles(), loadTrash()]);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "ファイルの削除に失敗しました。");
    }
  };

  const handleRestoreFile = async (f: TrashedFile) => {
    setError(null);
    try {
      await api.restoreFile(f.id);
      setNotice(`ファイル「${f.original_filename}」を復元しました。`);
      await Promise.all([loadFiles(), loadTrash()]);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "ファイルの復元に失敗しました。");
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

  const handlePurgeSelectedTrash = async () => {
    const ids = Array.from(selectedTrashIds);
    if (ids.length === 0) return;
    if (
      !window.confirm(
        `選択した ${ids.length} 件のファイルを完全に削除しますか？この操作は取り消せません。`,
      )
    ) {
      return;
    }
    setError(null);
    try {
      const res = await api.purgeFileTrash(ids);
      setSelectedTrashIds(new Set());
      setNotice(
        `${res.deleted_count} 件のファイルを完全に削除しました (${(res.freed_bytes / 1024).toFixed(1)} KB 解放)。`,
      );
      await loadTrash();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "選択ファイルの完全削除に失敗しました。");
    }
  };

  const toggleTrashSelection = (id: number) => {
    setSelectedTrashIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAllTrash = () => {
    if (selectedTrashIds.size === trashedFiles.length) {
      setSelectedTrashIds(new Set());
    } else {
      setSelectedTrashIds(new Set(trashedFiles.map((f) => f.id)));
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-bold text-slate-900">ファイル管理</h1>
          <p className="text-sm text-slate-500">
            SHA-256 ハッシュで重複排除された全物理ファイルの説明・参照元タスクを管理します。ファイル名にマウスオーバーすると説明を確認でき、クリックすると詳細ダイアログで編集できます。
          </p>
        </div>
        {activeTab === "files" && (
          <button
            type="button"
            onClick={handleCleanupOrphans}
            className="ml-auto inline-flex shrink-0 items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2 text-sm font-medium text-amber-800 hover:bg-amber-100"
          >
            <Trash2 className="h-4 w-4" />
            未使用ファイルをゴミ箱へ移動
          </button>
        )}
      </div>

      {/* Tabs: Files / Trash */}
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
            {trashedFiles.length}
          </span>
        </button>
      </div>

      {/* Filters (Files tab only) */}
      {activeTab === "files" && (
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
          未参照ファイルのみ表示
        </label>
        </div>
      )}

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
              ゴミ箱のファイルは削除から <strong>{TRASH_RETENTION_DAYS} 日</strong>{" "}
              経過すると自動的に完全削除されます。手動で選択して完全に削除することもできます。
            </span>
            <button
              type="button"
              disabled={selectedTrashIds.size === 0}
              onClick={() => void handlePurgeSelectedTrash()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-rose-700 disabled:opacity-40"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              選択したファイルを完全に削除 ({selectedTrashIds.size})
            </button>
          </div>

          {loadingTrash ? (
            <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-400">
              読み込み中...
            </div>
          ) : trashedFiles.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-400">
              ゴミ箱にファイルはありません。
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <tr>
                    <th className="w-10 px-4 py-3">
                      <input
                        type="checkbox"
                        checked={
                          trashedFiles.length > 0 && selectedTrashIds.size === trashedFiles.length
                        }
                        onChange={toggleSelectAllTrash}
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
                      <tr key={f.id} className="align-top hover:bg-slate-50/70 transition-colors">
                        <td className="px-4 py-3">
                          <input
                            type="checkbox"
                            checked={selectedTrashIds.has(f.id)}
                            onChange={() => toggleTrashSelection(f.id)}
                            aria-label={`${f.original_filename} を選択`}
                            className="rounded border-slate-300"
                          />
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-medium text-slate-800">{f.original_filename}</div>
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
            </div>
          )}
        </div>
      ) : loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-400">
          読み込み中...
        </div>
      ) : files.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-400">
          条件に一致するファイルはありません。
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
              <tr>
                <th className="px-4 py-3">ファイル名</th>
                <th className="px-4 py-3">SHA-256</th>
                <th className="px-4 py-3">MIME / サイズ</th>
                <th className="px-4 py-3">参照数</th>
                <th className="px-4 py-3 text-right">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {files.map((f) => {
                const hasDesc = Boolean(f.description.trim());
                return (
                  <tr key={f.id} className="align-top hover:bg-slate-50/70 transition-colors">
                    <td className="px-4 py-3">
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
                      {hasDesc && (
                        <div className="mt-0.5 max-w-md truncate text-xs text-slate-500">
                          {f.description.replace(/\s+/g, " ").trim()}
                        </div>
                      )}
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
                    <td className="px-4 py-3 text-xs text-slate-600">
                      <div>{f.content_type}</div>
                      <div>{(f.file_size / 1024).toFixed(1)} KB</div>
                    </td>
                    <td className="px-4 py-3">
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
                    <td className="px-4 py-3 text-right">
                      <a
                        href={api.getFileDownloadUrl(f.id, f.original_filename)}
                        className="inline-flex items-center gap-1 rounded-md bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-700 hover:bg-blue-100"
                      >
                        <Download className="h-3.5 w-3.5" />
                        DL
                      </a>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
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
                    {selectedDetail.content_type} ・ {(selectedDetail.file_size / 1024).toFixed(1)} KB ・ 登録:{" "}
                    {new Date(selectedDetail.created_at).toLocaleString("ja-JP")}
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
                  <a
                    href={api.getFileDownloadUrl(selectedDetail.id, selectedDetail.original_filename)}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700"
                  >
                    <Download className="h-3.5 w-3.5" />
                    ダウンロード
                  </a>
                </div>

                {/* File Description Editor */}
                <form onSubmit={handleSaveDescription} className="space-y-3">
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
                      onClick={() => void handleDelete(selectedDetail)}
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
                        {savingDesc ? "保存中..." : "説明を保存"}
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
                                      void handleSaveReferenceDescription(targetType, ref.attachment_id)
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

      {/* Force Delete Confirm Modal */}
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
              削除するとすべての添付リンクが解除され、ファイルはゴミ箱へ移動します（{TRASH_RETENTION_DAYS}日間保持され、復元できます）。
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
                  await Promise.all([loadFiles(), loadTrash()]);
                }}
                className="rounded-lg bg-red-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-red-700"
              >
                リンク解除してゴミ箱へ移動
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
