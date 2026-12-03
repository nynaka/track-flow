import { CheckCircle2, Download, FileArchive, FileJson, Upload } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { api, ApiError } from "../api/client";
import type { ImportResult, ImportValidationResult, TaskZipImportResult } from "../types/api";

export function TransferPage() {
  const [file, setFile] = useState<File | null>(null);
  const [mode, setMode] = useState<"merge" | "replace">("merge");
  const [validation, setValidation] = useState<ImportValidationResult | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Individual task ZIP import state
  const [taskZipFile, setTaskZipFile] = useState<File | null>(null);
  const [taskZipBusy, setTaskZipBusy] = useState(false);
  const [taskZipError, setTaskZipError] = useState<string | null>(null);
  const [taskZipResult, setTaskZipResult] = useState<TaskZipImportResult | null>(null);

  const handleTaskZipImport = async () => {
    if (!taskZipFile) return;
    setTaskZipBusy(true);
    setTaskZipError(null);
    setTaskZipResult(null);
    try {
      const res = await api.importTaskZip(taskZipFile, null);
      setTaskZipResult(res);
    } catch (err) {
      setTaskZipError(
        err instanceof ApiError ? err.message : "タスク ZIP のインポートに失敗しました。",
      );
    } finally {
      setTaskZipBusy(false);
    }
  };

  const handleValidate = async () => {
    if (!file) return;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const res = await api.validateImport(file);
      setValidation(res);
    } catch (err) {
      setValidation(null);
      setError(err instanceof ApiError ? err.message : "事前検証に失敗しました。");
    } finally {
      setBusy(false);
    }
  };

  const handleImport = async () => {
    if (!file) return;
    if (
      mode === "replace" &&
      !window.confirm("完全置換モードでは現在の全データが削除されます。実行してよろしいですか？")
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await api.executeImport(file, mode);
      setResult(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "インポートに失敗しました。");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">データ インポート / エクスポート</h1>
        <p className="text-sm text-slate-500">
          全タスク・作業項目・コメント・添付ファイルを可搬性の高い ZIP / JSON 形式でバックアップ・移行できます。
        </p>
      </div>

      {/* Export Section */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs space-y-4">
        <h2 className="text-base font-bold text-slate-900">エクスポート（バックアップ出力）</h2>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-4 space-y-3">
            <div className="flex items-center gap-2 font-semibold text-blue-900">
              <FileArchive className="h-5 w-5 text-blue-600" />
              フルアーカイブ（ZIP 形式・推奨）
            </div>
            <p className="text-xs text-slate-600">
              全データ（manifest.json / data.json）と添付ファイル実体を SHA-256 重複なしで同梱出力します。
            </p>
            <a
              href={api.getExportUrl("zip")}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
            >
              <Download className="h-4 w-4" />
              ZIP でエクスポート
            </a>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
            <div className="flex items-center gap-2 font-semibold text-slate-900">
              <FileJson className="h-5 w-5 text-slate-600" />
              メタデータのみ（JSON 形式）
            </div>
            <p className="text-xs text-slate-600">
              添付ファイル実体を除いた軽量テキストバックアップです。構成確認や差分比較に適しています。
            </p>
            <a
              href={api.getExportUrl("json")}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
            >
              <Download className="h-4 w-4" />
              JSON でエクスポート
            </a>
          </div>
        </div>
      </section>

      {/* Import Section */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs space-y-4">
        <h2 className="text-base font-bold text-slate-900">インポート（復元・マージ）</h2>

        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}

        <div className="space-y-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              インポートファイル（.zip または .json）
            </label>
            <input
              type="file"
              accept=".zip,.json"
              onChange={(e) => {
                setFile(e.target.files?.[0] ?? null);
                setValidation(null);
                setResult(null);
                setError(null);
              }}
              className="block w-full text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-blue-50 file:px-4 file:py-2 file:text-sm file:font-medium file:text-blue-700 hover:file:bg-blue-100"
            />
          </div>

          <div className="flex flex-wrap gap-4">
            <label className="inline-flex items-center gap-2 text-sm cursor-pointer">
              <input
                type="radio"
                name="importMode"
                value="merge"
                checked={mode === "merge"}
                onChange={() => setMode("merge")}
              />
              <span>
                <strong>マージ追加（推奨）</strong>: 既存データを保持し新規IDで追加（同一ファイルは再利用）
              </span>
            </label>
            <label className="inline-flex items-center gap-2 text-sm cursor-pointer">
              <input
                type="radio"
                name="importMode"
                value="replace"
                checked={mode === "replace"}
                onChange={() => setMode("replace")}
              />
              <span className="text-red-700">
                <strong>完全置換</strong>: 既存データをクリアして復元
              </span>
            </label>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!file || busy}
              onClick={handleValidate}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              事前検証（Dry-Run）
            </button>
            <button
              type="button"
              disabled={!file || busy || (validation !== null && !validation.valid)}
              onClick={handleImport}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-40"
            >
              <Upload className="h-4 w-4" />
              インポート実行
            </button>
          </div>
        </div>

        {validation && (
          <div
            className={`rounded-xl border p-4 text-sm space-y-2 ${
              validation.valid
                ? "border-emerald-200 bg-emerald-50/50"
                : "border-red-200 bg-red-50/50"
            }`}
          >
            <div className="font-bold">
              事前検証結果: {validation.valid ? "OK（インポート可能）" : "NG（エラーあり）"}
            </div>
            <div className="text-xs text-slate-700">
              タスク: {validation.counts.tasks} / 作業項目: {validation.counts.work_items} / コメント:{" "}
              {validation.counts.task_comments + validation.counts.work_item_comments} / ファイル:{" "}
              {validation.counts.stored_files}（既存重複再利用: {validation.duplicate_files_count} 件）
              {(validation.counts.retrospectives ?? 0) +
                (validation.counts.lessons_learned ?? 0) +
                (validation.counts.risks ?? 0) >
                0 && (
                <>
                  {" "}
                  / 振り返り: {validation.counts.retrospectives ?? 0} / 教訓:{" "}
                  {validation.counts.lessons_learned ?? 0} / リスク: {validation.counts.risks ?? 0}
                </>
              )}
            </div>
            {validation.warnings.length > 0 && (
              <ul className="list-disc pl-5 text-xs text-amber-800">
                {validation.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            )}
            {validation.errors.length > 0 && (
              <ul className="list-disc pl-5 text-xs text-red-700">
                {validation.errors.map((e, i) => (
                  <li key={i}>{e}</li>
                ))}
              </ul>
            )}
          </div>
        )}

        {result && (
          <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
            <div>
              <div className="font-bold">インポートが完了しました（モード: {result.mode}）</div>
              <div className="text-xs mt-1">
                タスク {result.imported_counts.tasks} 件・作業項目 {result.imported_counts.work_items}{" "}
                件を取り込みました（既存ファイル再利用: {result.reused_files_count} 件）。
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Task ZIP Import Section */}
      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs space-y-4">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            タスク個別 ZIP インポート
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            タスク詳細画面の「エクスポート」ボタンから出力した ZIP ファイルを取り込み、タスク・子タスク・作業項目・コメント・添付ファイルを復元します。
          </p>
        </div>

        {taskZipError && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {taskZipError}
          </div>
        )}

        <div className="space-y-3">
          <div>
            <label
              htmlFor="transfer-task-zip-input"
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              タスクエクスポート ZIP ファイル（.zip）
            </label>
            <input
              id="transfer-task-zip-input"
              type="file"
              accept=".zip"
              onChange={(e) => {
                setTaskZipFile(e.target.files?.[0] ?? null);
                setTaskZipError(null);
                setTaskZipResult(null);
              }}
              className="block text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-blue-50 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-blue-700 hover:file:bg-blue-100"
            />
          </div>
          <button
            type="button"
            disabled={!taskZipFile || taskZipBusy}
            onClick={() => void handleTaskZipImport()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white shadow-xs hover:bg-blue-700 disabled:opacity-50"
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
            {taskZipBusy ? "インポート中..." : "タスク ZIP をインポート"}
          </button>
        </div>

        {taskZipResult && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900"
          >
            <div className="flex items-start gap-2">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
              <div>
                <div className="font-bold">
                  「{taskZipResult.root_task_title}」を取り込みました
                </div>
                <div className="text-xs mt-1">
                  タスク {taskZipResult.imported_tasks} 件・作業項目{" "}
                  {taskZipResult.imported_work_items} 件・コメント{" "}
                  {taskZipResult.imported_comments} 件・添付ファイル{" "}
                  {taskZipResult.imported_attachments} 件
                </div>
              </div>
            </div>
            <Link
              to={`/tasks/${taskZipResult.root_task_id}`}
              className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-800"
            >
              タスク詳細を開く →
            </Link>
          </div>
        )}
      </section>
    </div>
  );
}
