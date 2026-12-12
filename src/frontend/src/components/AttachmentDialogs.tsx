import { Link2, Upload, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { ApiError } from "../api/client";
import type { FileFolder, StoredFile } from "../types/api";
import { FilePickerField } from "./FilePickerModal";
import { MarkdownEditor } from "./MarkdownEditor";

interface AttachmentDialogShellProps {
  title: string;
  subtitle?: string;
  submitting: boolean;
  submitDisabled: boolean;
  submitLabel: string;
  submitIcon?: ReactNode;
  error: string | null;
  onSubmit: (e: React.FormEvent) => void;
  onClose: () => void;
  children: ReactNode;
}

function AttachmentDialogShell({
  title,
  subtitle,
  submitting,
  submitDisabled,
  submitLabel,
  submitIcon,
  error,
  onSubmit,
  onClose,
  children,
}: AttachmentDialogShellProps) {
  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-6 py-4">
          <div className="min-w-0 space-y-0.5">
            <h2 className="text-base font-bold text-slate-900">{title}</h2>
            {subtitle && <p className="truncate text-xs text-slate-500">{subtitle}</p>}
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="閉じる"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:opacity-40"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
            {error && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
              >
                {error}
              </div>
            )}
            {children}
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-6 py-4">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:opacity-40"
            >
              キャンセル
            </button>
            <button
              type="submit"
              disabled={submitting || submitDisabled}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 px-4 py-2 text-sm font-medium text-white hover:bg-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:opacity-40"
            >
              {submitIcon}
              {submitting ? "処理中..." : submitLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export interface AttachmentUploadDialogProps {
  subtitle?: string;
  onUpload: (file: File, description: string) => Promise<void>;
  onClose: () => void;
}

export function AttachmentUploadDialog({
  subtitle,
  onUpload,
  onClose,
}: AttachmentUploadDialogProps) {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [description, setDescription] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile || submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      await onUpload(selectedFile, description);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "アップロードに失敗しました。");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AttachmentDialogShell
      title="ファイルをアップロード"
      subtitle={subtitle}
      submitting={submitting}
      submitDisabled={!selectedFile}
      submitLabel="アップロード"
      submitIcon={<Upload className="h-4 w-4" aria-hidden="true" />}
      error={error}
      onSubmit={handleSubmit}
      onClose={onClose}
    >
      <div>
        <label className="mb-1.5 block text-xs font-semibold text-slate-700">ファイル *</label>
        <input
          type="file"
          onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
          className="block w-full rounded-lg border border-slate-200 bg-slate-50/70 p-2 text-xs text-slate-600 file:mr-3 file:rounded-md file:border-0 file:bg-blue-50 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-blue-700 hover:file:bg-blue-100"
        />
      </div>

      <MarkdownEditor
        label="説明（Markdown 対応）"
        placeholder="ファイルの簡単な説明（Markdown 形式で記述できます）"
        value={description}
        onChange={setDescription}
        defaultMode="write"
        tabOrder={["write", "preview", "split"]}
        rows={8}
        textareaClassName="min-h-[200px] resize-y"
        previewClassName="min-h-[200px]"
      />
    </AttachmentDialogShell>
  );
}

export interface AttachmentLinkDialogProps {
  subtitle?: string;
  files: StoredFile[];
  folders: FileFolder[];
  loadingPicker: boolean;
  onOpenPicker: () => void;
  onLink: (fileId: number, description: string) => Promise<void>;
  onClose: () => void;
}

export function AttachmentLinkDialog({
  subtitle,
  files,
  folders,
  loadingPicker,
  onOpenPicker,
  onLink,
  onClose,
}: AttachmentLinkDialogProps) {
  const [selectedFileId, setSelectedFileId] = useState("");
  const [description, setDescription] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFileId || submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      await onLink(Number(selectedFileId), description);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "既存ファイルのリンクに失敗しました。");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AttachmentDialogShell
      title="既存ファイルをリンク"
      subtitle={subtitle}
      submitting={submitting}
      submitDisabled={!selectedFileId}
      submitLabel="既存ファイルをリンク"
      submitIcon={<Link2 className="h-4 w-4" aria-hidden="true" />}
      error={error}
      onSubmit={handleSubmit}
      onClose={onClose}
    >
      <div>
        <label className="mb-1.5 block text-xs font-semibold text-slate-700">
          アップロード済みファイル *
        </label>
        <FilePickerField
          files={files}
          folders={folders}
          selectedFileId={selectedFileId}
          onChange={setSelectedFileId}
          onOpenPicker={onOpenPicker}
          loading={loadingPicker}
          ariaLabel="既存ファイル選択"
        />
      </div>

      <MarkdownEditor
        label="説明（Markdown 対応）"
        placeholder="この対象での説明（Markdown 形式で記述できます）"
        value={description}
        onChange={setDescription}
        defaultMode="write"
        tabOrder={["write", "preview", "split"]}
        rows={8}
        textareaClassName="min-h-[200px] resize-y"
        previewClassName="min-h-[200px]"
      />
    </AttachmentDialogShell>
  );
}

export interface AttachmentDescriptionDialogProps {
  filename: string;
  subtitle?: string;
  initialDescription: string;
  onSave: (description: string) => Promise<void>;
  onClose: () => void;
}

export function AttachmentDescriptionDialog({
  filename,
  subtitle,
  initialDescription,
  onSave,
  onClose,
}: AttachmentDescriptionDialogProps) {
  const [description, setDescription] = useState(initialDescription);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      await onSave(description);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "説明の更新に失敗しました。");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AttachmentDialogShell
      title="添付ファイルの説明を編集"
      subtitle={subtitle ? `${subtitle} / ${filename}` : filename}
      submitting={submitting}
      submitDisabled={false}
      submitLabel="保存"
      error={error}
      onSubmit={handleSubmit}
      onClose={onClose}
    >
      <MarkdownEditor
        label="説明（Markdown 対応）"
        placeholder="ファイルの簡単な説明（Markdown 形式で記述できます）"
        value={description}
        onChange={setDescription}
        defaultMode="write"
        tabOrder={["write", "preview", "split"]}
        rows={8}
        textareaClassName="min-h-[200px] resize-y"
        previewClassName="min-h-[200px]"
      />
    </AttachmentDialogShell>
  );
}
