import {
  ArrowLeft,
  BookOpen,
  Download,
  ExternalLink,
  Keyboard,
  Link2,
  Paperclip,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { api, ApiError } from "../api/client";
import type { CommentTag, FileFolder, Priority, StoredFile, WorkItemDetail } from "../types/api";
import { formatJstDateTime, parseUtcTimestamp } from "../utils/datetime";
import { PRIORITIES, getPriorityLabel } from "../utils/priority";
import { openWorkItemPopout } from "../utils/workItemPopout";
import { CommentTagBadges, CommentTagSelector } from "./CommentTagSelector";
import { FilePickerField } from "./FilePickerModal";
import { MarkdownEditor } from "./MarkdownEditor";
import { MarkdownHelpPanel, type MarkdownHelpTab } from "./MarkdownHelpPanel";
import { MarkdownView } from "./MarkdownView";

interface WorkItemModalProps {
  item: WorkItemDetail;
  onClose: () => void;
  onUpdated: () => Promise<void>;
  variant?: "modal" | "page";
}

export function WorkItemModal({
  item,
  onClose,
  onUpdated,
  variant = "modal",
}: WorkItemModalProps) {
  const isPage = variant === "page";
  const [activeHelpTab, setActiveHelpTab] = useState<MarkdownHelpTab | null>(null);
  const [title, setTitle] = useState(item.title);
  const [description, setDescription] = useState(item.description);
  const [priority, setPriority] = useState<Priority>(item.priority);
  const [plannedStart, setPlannedStart] = useState(item.planned_start_date ?? "");
  const [plannedEnd, setPlannedEnd] = useState(item.planned_end_date ?? "");
  const [actualStart, setActualStart] = useState(item.actual_start_date ?? "");
  const [actualEnd, setActualEnd] = useState(item.actual_end_date ?? "");
  const [progress, setProgress] = useState<number>(item.progress ?? 0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Attachment upload & reuse
  const [uploadDesc, setUploadDesc] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [existingFiles, setExistingFiles] = useState<StoredFile[]>([]);
  const [fileFolders, setFileFolders] = useState<FileFolder[]>([]);
  const [loadingFilePicker, setLoadingFilePicker] = useState(false);
  const [linkFileId, setLinkFileId] = useState<string>("");
  const [linkDesc, setLinkDesc] = useState("");
  const [editingAttId, setEditingAttId] = useState<number | null>(null);
  const [editingAttDesc, setEditingAttDesc] = useState("");

  // Comments
  const [newComment, setNewComment] = useState("");
  const [newCommentTags, setNewCommentTags] = useState<CommentTag[]>([]);
  const [editingCommentId, setEditingCommentId] = useState<number | null>(null);
  const [editingCommentBody, setEditingCommentBody] = useState("");
  const [editingCommentTags, setEditingCommentTags] = useState<CommentTag[]>([]);

  useEffect(() => {
    setTitle(item.title);
    setDescription(item.description);
    setPriority(item.priority);
    setPlannedStart(item.planned_start_date ?? "");
    setPlannedEnd(item.planned_end_date ?? "");
    setActualStart(item.actual_start_date ?? "");
    setActualEnd(item.actual_end_date ?? "");
    setProgress(item.progress ?? 0);
  }, [item]);

  useEffect(() => {
    api.listFiles().then(setExistingFiles).catch(() => {});
  }, []);

  const refreshFilePickerData = async () => {
    setLoadingFilePicker(true);
    try {
      const [files, folders] = await Promise.all([
        api.listFiles(),
        api.listFileFolders().catch(() => [] as FileFolder[]),
      ]);
      setExistingFiles(files);
      setFileFolders(folders);
    } catch {
      // Keep previously loaded list if refresh fails
    } finally {
      setLoadingFilePicker(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setSaving(true);
    try {
      const nextProgress = actualEnd ? 100 : Math.max(0, Math.min(100, Math.round(progress)));
      await api.updateWorkItem(item.id, {
        title: title.trim(),
        description,
        priority,
        planned_start_date: plannedStart || null,
        planned_end_date: plannedEnd || null,
        actual_start_date: actualStart || null,
        actual_end_date: actualEnd || null,
        progress: nextProgress,
      });
      setProgress(nextProgress);
      await onUpdated();
      setNotice("作業項目を保存しました。");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "保存に失敗しました。");
    } finally {
      setSaving(false);
    }
  };

  const handleUpload = async () => {
    if (!selectedFile) return;
    setError(null);
    setNotice(null);
    try {
      const att = await api.uploadAttachment(item.id, selectedFile, uploadDesc);
      setSelectedFile(null);
      setUploadDesc("");
      setNotice(
        att.deduplicated
          ? "既存の同一物理ファイルを再利用してリンクしました（重複保存なし）。"
          : "ファイルをアップロードしました。",
      );
      await onUpdated();
      api.listFiles().then(setExistingFiles).catch(() => {});
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "アップロードに失敗しました。");
    }
  };

  const handleLinkExisting = async () => {
    if (!linkFileId) return;
    setError(null);
    try {
      await api.linkExistingFile(item.id, {
        file_id: Number(linkFileId),
        description: linkDesc,
      });
      setLinkFileId("");
      setLinkDesc("");
      setNotice("既存ファイルをリンクしました。");
      await onUpdated();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "リンクに失敗しました。");
    }
  };

  const handleAddComment = async () => {
    if (!newComment.trim()) return;
    setError(null);
    try {
      await api.createWorkItemComment(item.id, newComment, newCommentTags);
      setNewComment("");
      setNewCommentTags([]);
      await onUpdated();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "コメント投稿に失敗しました。");
    }
  };

  const handleOpenPopout = () => {
    const opened = openWorkItemPopout(item.id);
    if (opened) {
      onClose();
    }
  };

  const innerContent = (
    <div className={isPage ? "mx-auto w-full flex-1 space-y-6 p-5 sm:p-6 lg:px-8" : "flex-1 overflow-y-auto p-6 space-y-6"}>
      <div className={isPage ? "rounded-xl border border-slate-200 bg-white p-5 sm:p-6 shadow-xs space-y-6" : "space-y-6"}>
          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              {error}
            </div>
          )}
          {notice && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
              {notice}
            </div>
          )}

          <form onSubmit={handleSave} className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
              <div className="sm:col-span-3">
                <label className="block text-xs font-semibold text-slate-700 mb-1">作業項目名</label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">優先度</label>
                <select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as Priority)}
                  aria-label="作業項目の優先度"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                >
                  {PRIORITIES.map((p) => (
                    <option key={p} value={p}>
                      {getPriorityLabel(p)}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">予定開始日</label>
                <input
                  type="date"
                  value={plannedStart}
                  onChange={(e) => setPlannedStart(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">予定終了日</label>
                <input
                  type="date"
                  value={plannedEnd}
                  onChange={(e) => setPlannedEnd(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">実績開始日</label>
                <input
                  type="date"
                  value={actualStart}
                  onChange={(e) => setActualStart(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">実績終了日</label>
                <input
                  type="date"
                  value={actualEnd}
                  onChange={(e) => setActualEnd(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                />
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-3.5 py-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                <label
                  htmlFor="work-item-progress-input"
                  className="text-xs font-semibold text-slate-700"
                >
                  進捗率（WBS イナズマ線に反映・実績終了日の保存時は自動で 100%）
                </label>
                <div className="flex items-center gap-1.5">
                  {[0, 25, 50, 75, 100].map((pct) => (
                    <button
                      key={pct}
                      type="button"
                      onClick={() => setProgress(pct)}
                      className={`rounded px-2 py-0.5 text-[11px] font-medium transition-colors ${
                        progress === pct
                          ? "bg-blue-600 text-white"
                          : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-100"
                      }`}
                    >
                      {pct}%
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-center gap-3">
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={progress}
                  onChange={(e) => setProgress(Number(e.target.value))}
                  aria-label="進捗率スライダー"
                  className="flex-1 accent-blue-600"
                />
                <div className="flex items-center gap-1">
                  <input
                    id="work-item-progress-input"
                    type="number"
                    min={0}
                    max={100}
                    value={progress}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (!Number.isNaN(val)) {
                        setProgress(Math.max(0, Math.min(100, Math.round(val))));
                      }
                    }}
                    className="w-16 rounded-lg border border-slate-300 bg-white px-2 py-1 text-right text-sm tabular-nums"
                  />
                  <span className="text-xs font-medium text-slate-600">%</span>
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
              <div className="min-w-0 flex-1">
                <MarkdownEditor
                  label="詳細内容（Markdown）"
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
                  value={description}
                  onChange={setDescription}
                  tabOrder={["preview", "write", "split"]}
                  defaultMode={isPage ? "split" : "preview"}
                  rows={isPage ? 14 : 6}
                  textareaClassName={isPage ? "min-h-[38vh] resize-y" : ""}
                  previewClassName={isPage ? "min-h-[38vh]" : ""}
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

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {saving ? "保存中..." : "基本情報を保存"}
              </button>
            </div>
          </form>

          {/* Attachments Section */}
          <section className="border-t border-slate-200 pt-5 space-y-3">
            <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Paperclip className="h-4 w-4 text-slate-500" />
              添付ファイル ({item.attachments.length})
            </h3>

            <div className="grid grid-cols-1 gap-4 rounded-xl bg-slate-50 p-4 md:grid-cols-2">
              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-700">新規アップロード</div>
                <input
                  type="file"
                  onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
                  className="block w-full text-xs text-slate-600 file:mr-2 file:rounded-md file:border-0 file:bg-blue-50 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-blue-700 hover:file:bg-blue-100"
                />
                <MarkdownEditor
                  label="説明（Markdown 対応）"
                  placeholder="ファイルの簡単な説明（Markdown 形式で数行記述できます）"
                  value={uploadDesc}
                  onChange={setUploadDesc}
                  rows={3}
                />
                <button
                  type="button"
                  disabled={!selectedFile}
                  onClick={handleUpload}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-900 disabled:opacity-40"
                >
                  <Upload className="h-3.5 w-3.5" />
                  アップロード
                </button>
              </div>

              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-700">アップロード済みファイルを再利用リンク</div>
                <FilePickerField
                  files={existingFiles}
                  folders={fileFolders}
                  selectedFileId={linkFileId}
                  onChange={setLinkFileId}
                  onOpenPicker={() => void refreshFilePickerData()}
                  loading={loadingFilePicker}
                  ariaLabel="既存ファイル選択"
                />
                <MarkdownEditor
                  label="説明（Markdown 対応）"
                  placeholder="この作業項目での説明（Markdown 形式で数行記述できます）"
                  value={linkDesc}
                  onChange={setLinkDesc}
                  rows={3}
                />
                <button
                  type="button"
                  disabled={!linkFileId}
                  onClick={handleLinkExisting}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                >
                  <Link2 className="h-3.5 w-3.5" />
                  既存ファイルをリンク
                </button>
              </div>
            </div>

            {item.attachments.length === 0 ? (
              <p className="text-xs text-slate-400">添付ファイルはありません。</p>
            ) : (
              <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                {[...item.attachments]
                  .sort(
                    (a, b) =>
                      parseUtcTimestamp(b.created_at).getTime() -
                        parseUtcTimestamp(a.created_at).getTime() || b.id - a.id,
                  )
                  .map((att) => (
                  <li key={att.id} className="space-y-2 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0 flex-1 flex flex-wrap items-baseline gap-2">
                        <span className="text-sm font-medium text-slate-900 truncate">
                          {att.display_filename}
                        </span>
                        <span className="text-xs text-slate-400">
                          {(att.file_size / 1024).toFixed(1)} KB
                        </span>
                        <span className="text-xs text-slate-400">
                          アップロード: {formatJstDateTime(att.created_at)}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingAttId(att.id);
                            setEditingAttDesc(att.description);
                          }}
                          className="rounded-md px-2 py-1 text-xs text-slate-600 hover:bg-slate-100"
                        >
                          説明編集
                        </button>
                        <a
                          href={api.getFileDownloadUrl(att.file_id, att.display_filename)}
                          className="inline-flex items-center gap-1 rounded-md bg-blue-50 px-2 py-1 text-xs font-medium text-blue-700 hover:bg-blue-100"
                        >
                          <Download className="h-3.5 w-3.5" />
                          DL
                        </a>
                        <button
                          type="button"
                          onClick={async () => {
                            await api.unlinkAttachment(att.id);
                            await onUpdated();
                          }}
                          aria-label="添付リンク解除"
                          className="rounded-md p-1 text-red-600 hover:bg-red-50"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    {editingAttId === att.id ? (
                      <div className="space-y-2">
                        <MarkdownEditor
                          label="説明（Markdown 対応）"
                          value={editingAttDesc}
                          onChange={setEditingAttDesc}
                          rows={3}
                        />
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingAttId(null)}
                            className="rounded-lg border border-slate-300 px-3 py-1 text-xs text-slate-600 hover:bg-slate-50"
                          >
                            キャンセル
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await api.updateAttachment(att.id, { description: editingAttDesc });
                              setEditingAttId(null);
                              await onUpdated();
                            }}
                            className="rounded-lg bg-blue-600 px-3 py-1 text-xs font-medium text-white hover:bg-blue-700"
                          >
                            保存
                          </button>
                        </div>
                      </div>
                    ) : att.description.trim() ? (
                      <div className="rounded-lg bg-slate-50/70 px-3 py-2">
                        <MarkdownView content={att.description} />
                      </div>
                    ) : (
                      <div className="text-xs text-slate-400">説明なし</div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Comments Section */}
          <section className="border-t border-slate-200 pt-5 space-y-3">
            <h3 className="text-sm font-bold text-slate-900">
              作業項目コメント ({item.comments.length})
            </h3>
            <div className="space-y-2">
              {[...item.comments]
                .sort(
                  (a, b) =>
                    parseUtcTimestamp(b.created_at).getTime() -
                      parseUtcTimestamp(a.created_at).getTime() || b.id - a.id,
                )
                .map((c) => (
                <div key={c.id} className="rounded-xl border border-slate-200 p-3">
                  {editingCommentId === c.id ? (
                    <div className="space-y-2">
                      <CommentTagSelector
                        selected={editingCommentTags}
                        onChange={setEditingCommentTags}
                        compact
                      />
                      <MarkdownEditor value={editingCommentBody} onChange={setEditingCommentBody} rows={3} />
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingCommentId(null)}
                          className="rounded-lg border border-slate-300 px-3 py-1 text-xs"
                        >
                          キャンセル
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await api.updateWorkItemComment(
                              c.id,
                              editingCommentBody,
                              editingCommentTags,
                            );
                            setEditingCommentId(null);
                            await onUpdated();
                          }}
                          className="rounded-lg bg-blue-600 px-3 py-1 text-xs text-white"
                        >
                          更新
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      {c.tags && c.tags.length > 0 && (
                        <div className="mb-2">
                          <CommentTagBadges tags={c.tags} />
                        </div>
                      )}
                      <MarkdownView content={c.body} />
                      <div className="mt-2 flex items-center justify-between text-xs text-slate-400">
                        <span>{formatJstDateTime(c.updated_at)}</span>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingCommentId(c.id);
                              setEditingCommentBody(c.body);
                              setEditingCommentTags(c.tags ?? []);
                            }}
                            className="text-slate-600 hover:text-blue-600"
                          >
                            編集
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await api.deleteWorkItemComment(c.id);
                              await onUpdated();
                            }}
                            className="text-red-600 hover:underline"
                          >
                            削除
                          </button>
                        </div>
                      </div>
                    </>
                  )}
                </div>
              ))}
            </div>

            <div className="space-y-2 pt-2">
              <CommentTagSelector
                selected={newCommentTags}
                onChange={setNewCommentTags}
                compact
              />
              <MarkdownEditor
                label="新規コメント"
                value={newComment}
                onChange={setNewComment}
                rows={3}
              />
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={!newComment.trim()}
                  onClick={handleAddComment}
                  className="rounded-lg bg-slate-800 px-4 py-1.5 text-xs font-medium text-white hover:bg-slate-900 disabled:opacity-40"
                >
                  コメント投稿
                </button>
              </div>
            </div>
          </section>
      </div>
    </div>
  );

  if (isPage) {
    return (
      <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
        <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
            <div className="flex min-w-0 items-center gap-3">
              <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-xs font-extrabold text-white">
                TF
              </span>
              <div className="min-w-0">
                <p className="text-[11px] font-medium text-slate-500">作業項目詳細</p>
                <h1 className="truncate text-base font-bold text-slate-900">{item.title}</h1>
              </div>
            </div>
            <a
              href={`/tasks/${item.task_id}`}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              タスク詳細
            </a>
          </div>
        </header>
        {innerContent}
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="作業項目詳細"
    >
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col rounded-2xl bg-white shadow-xl overflow-hidden">
        <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-6 py-4">
          <h2 className="text-lg font-bold text-slate-900">作業項目詳細</h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleOpenPopout}
              title="別ウィンドウで大きく表示・編集する"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              別ウィンドウ
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="閉じる"
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>
        {innerContent}
      </div>
    </div>
  );
}
