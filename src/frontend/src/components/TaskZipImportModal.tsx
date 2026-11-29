import { CheckCircle2, FileArchive, Upload, X } from "lucide-react";
import { type FormEvent, useState } from "react";
import { Link } from "react-router-dom";
import { api, ApiError } from "../api/client";
import type { TaskSummary, TaskZipImportResult } from "../types/api";
import { getTaskStatusLabel } from "../utils/taskStatus";

interface TaskZipImportModalProps {
  open: boolean;
  parentTasks: TaskSummary[];
  onClose: () => void;
  onImported?: (result: TaskZipImportResult) => void;
}

export function TaskZipImportModal({
  open,
  parentTasks,
  onClose,
  onImported,
}: TaskZipImportModalProps) {
  const [file, setFile] = useState<File | null>(null);
  const [parentId, setParentId] = useState<string>("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<TaskZipImportResult | null>(null);

  if (!open) return null;

  const handleClose = () => {
    setFile(null);
    setParentId("");
    setError(null);
    setResult(null);
    onClose();
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!file) return;
    setSubmitting(true);
    setError(null);
    try {
      const parsedParent = parentId ? Number(parentId) : null;
      const res = await api.importTaskZip(file, parsedParent);
      setResult(res);
      onImported?.(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "ZIP からのタスクインポートに失敗しました。");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="タスク ZIP インポート"
    >
      <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FileArchive className="h-5 w-5 text-blue-600" aria-hidden="true" />
            <h2 className="text-lg font-bold text-slate-900">ZIP からタスクをインポート</h2>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="閉じる"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <p className="text-xs text-slate-500">
          タスク詳細画面の「エクスポート」で出力した ZIP ファイルから、タスク・子タスク・作業項目・コメント・添付ファイルを復元して取り込みます。
        </p>

        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
            {error}
          </div>
        )}

        {result ? (
          <div className="space-y-4">
            <div
              role="status"
              className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900"
            >
              <CheckCircle2
                className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600"
                aria-hidden="true"
              />
              <div className="space-y-1">
                <div className="font-bold">「{result.root_task_title}」をインポートしました</div>
                <div className="text-xs text-emerald-800">
                  タスク {result.imported_tasks} 件・作業項目 {result.imported_work_items}{" "}
                  件・コメント {result.imported_comments} 件・添付ファイル{" "}
                  {result.imported_attachments} 件
                  {result.reused_files > 0 && `（既存ファイル再利用 ${result.reused_files} 件）`}
                </div>
                {result.warnings.length > 0 && (
                  <ul className="list-disc pl-4 pt-1 text-xs text-amber-800">
                    {result.warnings.map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={handleClose}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                閉じる
              </button>
              <Link
                to={`/tasks/${result.root_task_id}`}
                onClick={handleClose}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
              >
                インポートしたタスクを開く
              </Link>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="task-zip-import-file"
                className="mb-1 block text-xs font-semibold text-slate-700"
              >
                タスクエクスポート ZIP ファイル *
              </label>
              <input
                id="task-zip-import-file"
                type="file"
                accept=".zip"
                required
                onChange={(e) => {
                  setFile(e.target.files?.[0] ?? null);
                  setError(null);
                }}
                className="block w-full text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-blue-50 file:px-3 file:py-2 file:text-xs file:font-semibold file:text-blue-700 hover:file:bg-blue-100"
              />
            </div>

            <div>
              <label
                htmlFor="task-zip-import-parent"
                className="mb-1 block text-xs font-semibold text-slate-700"
              >
                取り込み先の親タスク（任意）
              </label>
              <select
                id="task-zip-import-parent"
                value={parentId}
                onChange={(e) => setParentId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
              >
                <option value="">なし（ルートタスクとしてインポート）</option>
                {parentTasks.map((t) => (
                  <option key={t.id} value={t.id}>
                    [{getTaskStatusLabel(t.status)}] #{t.id} {t.title}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={handleClose}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                キャンセル
              </button>
              <button
                type="submit"
                disabled={!file || submitting}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white shadow-xs hover:bg-blue-700 disabled:opacity-50"
              >
                <Upload className="h-4 w-4" aria-hidden="true" />
                {submitting ? "インポート中..." : "インポート実行"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
