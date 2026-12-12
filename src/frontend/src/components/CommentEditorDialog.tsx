import { X } from "lucide-react";
import { useState } from "react";
import { ApiError } from "../api/client";
import type { CommentTag } from "../types/api";
import { CommentTagSelector } from "./CommentTagSelector";
import { MarkdownEditor } from "./MarkdownEditor";

export interface CommentEditorDialogProps {
  title: string;
  subtitle?: string;
  initialBody?: string;
  initialTags?: CommentTag[];
  submitLabel: string;
  onSubmit: (body: string, tags: CommentTag[]) => Promise<void>;
  onClose: () => void;
}

export function CommentEditorDialog({
  title,
  subtitle,
  initialBody = "",
  initialTags = [],
  submitLabel,
  onSubmit,
  onClose,
}: CommentEditorDialogProps) {
  const [body, setBody] = useState(initialBody);
  const [tags, setTags] = useState<CommentTag[]>(initialTags);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!body.trim() || submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      await onSubmit(body, tags);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "コメントの保存に失敗しました。");
    } finally {
      setSubmitting(false);
    }
  };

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

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
            {error && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
              >
                {error}
              </div>
            )}

            <CommentTagSelector selected={tags} onChange={setTags} />

            <MarkdownEditor
              label="コメント本文（Markdown）"
              value={body}
              onChange={setBody}
              defaultMode="write"
              tabOrder={["write", "preview", "split"]}
              rows={10}
              textareaClassName="min-h-[240px] resize-y"
              previewClassName="min-h-[240px]"
            />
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
              disabled={submitting || !body.trim()}
              className="rounded-lg bg-slate-800 px-4 py-2 text-sm font-medium text-white hover:bg-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:opacity-40"
            >
              {submitting ? "保存中..." : submitLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
