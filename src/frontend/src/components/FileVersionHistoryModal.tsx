import { Download, FileText, History, RotateCcw, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { api, ApiError } from "../api/client";
import type { FileTextContent, FileVersion, StoredFile, StoredFileDetail } from "../types/api";
import { formatJstDateTime } from "../utils/datetime";
import { computeLineDiff } from "../utils/diff";

interface FileVersionHistoryModalProps {
  file: StoredFile;
  onClose: () => void;
  onRestored: (restored: StoredFileDetail, versionNumber: number) => Promise<void>;
}

type DiffViewMode = "vs_latest" | "vs_prev" | "preview";

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function FileVersionHistoryModal({
  file,
  onClose,
  onRestored,
}: FileVersionHistoryModalProps) {
  const [versions, setVersions] = useState<FileVersion[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [viewMode, setViewMode] = useState<DiffViewMode>("vs_latest");
  const [restoring, setRestoring] = useState(false);

  // Cached text content: key "latest" or `v:${versionId}`
  const [textCache, setTextCache] = useState<Record<string, FileTextContent>>({});
  const [loadingText, setLoadingText] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    setTextCache({});
    void api
      .listFileVersions(file.id)
      .then((list) => {
        if (!active) return;
        setVersions(list);
        setSelectedId(list[0]?.id ?? null);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof ApiError ? err.message : "バージョン履歴の取得に失敗しました。");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [file.id]);

  const selectedIndex = useMemo(
    () => versions.findIndex((v) => v.id === selectedId),
    [versions, selectedId],
  );
  const selectedVersion = selectedIndex >= 0 ? versions[selectedIndex] : null;
  // versions is sorted descending (v3, v2, v1), so previous older version is index + 1
  const prevVersion =
    selectedIndex >= 0 && selectedIndex + 1 < versions.length
      ? versions[selectedIndex + 1]
      : null;

  // Fetch required text contents lazily when selectedVersion / viewMode changes
  useEffect(() => {
    if (!selectedVersion) return;
    let active = true;

    const needed: Array<{ key: string; fetcher: () => Promise<FileTextContent> }> = [];
    const selKey = `v:${selectedVersion.id}`;
    if (!(selKey in textCache)) {
      needed.push({
        key: selKey,
        fetcher: () => api.getFileVersionText(file.id, selectedVersion.id),
      });
    }
    if (viewMode === "vs_latest" && !("latest" in textCache)) {
      needed.push({
        key: "latest",
        fetcher: () => api.getFileText(file.id),
      });
    }
    if (viewMode === "vs_prev" && prevVersion) {
      const prevKey = `v:${prevVersion.id}`;
      if (!(prevKey in textCache)) {
        needed.push({
          key: prevKey,
          fetcher: () => api.getFileVersionText(file.id, prevVersion.id),
        });
      }
    }

    if (needed.length === 0) return;

    setLoadingText(true);
    void Promise.all(
      needed.map(async (item) => {
        const res = await item.fetcher();
        return [item.key, res] as const;
      }),
    )
      .then((entries) => {
        if (!active) return;
        setTextCache((prev) => {
          const next = { ...prev };
          for (const [k, v] of entries) {
            next[k] = v;
          }
          return next;
        });
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err instanceof ApiError ? err.message : "ファイルテキストの読み込みに失敗しました。",
        );
      })
      .finally(() => {
        if (active) setLoadingText(false);
      });

    return () => {
      active = false;
    };
  }, [file.id, selectedVersion, prevVersion, viewMode, textCache]);

  const selectedText = selectedVersion ? textCache[`v:${selectedVersion.id}`] : undefined;
  const latestText = textCache["latest"];
  const prevText = prevVersion ? textCache[`v:${prevVersion.id}`] : undefined;

  const diffState = useMemo(() => {
    if (!selectedVersion) return null;
    if (viewMode === "preview") {
      return { kind: "preview" as const, target: selectedText };
    }
    if (viewMode === "vs_latest") {
      if (!selectedText || !latestText) return { kind: "loading" as const };
      if (!selectedText.is_text || !latestText.is_text) {
        return {
          kind: "unavailable" as const,
          reason:
            selectedText.reason ||
            latestText.reason ||
            "テキスト系ファイルではないため差分表示に対応していません。",
        };
      }
      return {
        kind: "diff" as const,
        oldLabel: `v${selectedVersion.version_number}（${formatJstDateTime(selectedVersion.created_at)}）`,
        newLabel: `現在の最新版 v${file.current_version ?? versions.length + 1}`,
        diff: computeLineDiff(selectedText.content ?? "", latestText.content ?? ""),
      };
    }
    if (viewMode === "vs_prev") {
      if (!selectedText) return { kind: "loading" as const };
      if (!selectedText.is_text) {
        return {
          kind: "unavailable" as const,
          reason:
            selectedText.reason || "テキスト系ファイルではないため差分表示に対応していません。",
        };
      }
      if (!prevVersion) {
        return {
          kind: "diff" as const,
          oldLabel: "（最初のバージョン）",
          newLabel: `v${selectedVersion.version_number}（${formatJstDateTime(selectedVersion.created_at)}）`,
          diff: computeLineDiff("", selectedText.content ?? ""),
        };
      }
      if (!prevText) return { kind: "loading" as const };
      if (!prevText.is_text) {
        return {
          kind: "unavailable" as const,
          reason: prevText.reason || "直前の版がテキストではないため差分表示できません。",
        };
      }
      return {
        kind: "diff" as const,
        oldLabel: `v${prevVersion.version_number}（${formatJstDateTime(prevVersion.created_at)}）`,
        newLabel: `v${selectedVersion.version_number}（${formatJstDateTime(selectedVersion.created_at)}）`,
        diff: computeLineDiff(prevText.content ?? "", selectedText.content ?? ""),
      };
    }
    return null;
  }, [
    selectedVersion,
    prevVersion,
    viewMode,
    selectedText,
    latestText,
    prevText,
    file.current_version,
    versions.length,
  ]);

  const handleRestore = async () => {
    if (!selectedVersion) return;
    if (
      !window.confirm(
        `バージョン v${selectedVersion.version_number} の内容に戻しますか？\n（現在の最新版は新しい過去バージョンとして自動保存されるため、いつでも元に戻せます）`,
      )
    ) {
      return;
    }
    setRestoring(true);
    setError(null);
    try {
      const restored = await api.restoreFileVersion(file.id, selectedVersion.id);
      await onRestored(restored, selectedVersion.version_number);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "バージョンの復元に失敗しました。");
    } finally {
      setRestoring(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="ファイルバージョン履歴と差分"
      onClick={onClose}
    >
      <div
        className="flex h-[85vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <header className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <div className="flex items-center gap-2 min-w-0">
            <History className="h-5 w-5 shrink-0 text-blue-600" aria-hidden="true" />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="truncate text-base font-bold text-slate-900">
                  バージョン履歴・差分: {file.original_filename}
                </h2>
                <span className="inline-flex shrink-0 rounded-full bg-blue-100 px-2 py-0.5 text-[11px] font-semibold text-blue-800">
                  現在 v{file.current_version ?? versions.length + 1}
                </span>
              </div>
              <p className="text-xs text-slate-500">
                同一フォルダ・同一ファイル名で更新された過去バージョンを確認し、テキスト差分表示・ダウンロード・復元ができます。
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="履歴モーダルを閉じる"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </header>

        {error && (
          <div className="mx-5 mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {error}
          </div>
        )}

        {/* Body */}
        {loading ? (
          <div className="flex flex-1 items-center justify-center text-sm text-slate-400">
            履歴を読み込み中...
          </div>
        ) : versions.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 p-8 text-center text-sm text-slate-500">
            <History className="h-10 w-10 text-slate-300" aria-hidden="true" />
            <p>まだ過去バージョンはありません。</p>
            <p className="text-xs text-slate-400">
              同じフォルダに同一ファイル名で異なる内容のファイルをアップロードすると、旧ファイルが自動でバージョン保存されます。
            </p>
          </div>
        ) : (
          <div className="flex flex-1 min-h-0 flex-col md:flex-row">
            {/* Left: Version List */}
            <aside
              aria-label="過去バージョン一覧"
              className="w-full shrink-0 border-b border-slate-200 bg-slate-50/70 overflow-y-auto md:w-64 md:border-b-0 md:border-r"
            >
              <ul className="divide-y divide-slate-200/70">
                {versions.map((v) => {
                  const active = v.id === selectedId;
                  return (
                    <li key={v.id}>
                      <button
                        type="button"
                        onClick={() => setSelectedId(v.id)}
                        className={`w-full px-4 py-3 text-left transition-colors ${
                          active ? "bg-blue-50 border-l-4 border-l-blue-600" : "hover:bg-slate-100"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex rounded bg-slate-800 px-1.5 py-0.5 text-[11px] font-bold text-white">
                            v{v.version_number}
                          </span>
                          <span className="text-[11px] text-slate-500">
                            {formatJstDateTime(v.created_at)}
                          </span>
                        </div>
                        <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-slate-600">
                          <span>{formatFileSize(v.file_size)}</span>
                          <span className="font-mono text-slate-400">
                            {v.sha256_hash.slice(0, 8)}
                          </span>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </aside>

            {/* Right: Diff / Preview Pane */}
            <section className="flex flex-1 min-w-0 flex-col overflow-hidden">
              {selectedVersion && (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-2.5">
                    <div
                      role="tablist"
                      aria-label="履歴表示モード"
                      className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs"
                    >
                      <button
                        type="button"
                        role="tab"
                        aria-selected={viewMode === "vs_latest"}
                        onClick={() => setViewMode("vs_latest")}
                        className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                          viewMode === "vs_latest"
                            ? "bg-white text-slate-900 shadow-2xs"
                            : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        最新版との差分
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={viewMode === "vs_prev"}
                        onClick={() => setViewMode("vs_prev")}
                        className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                          viewMode === "vs_prev"
                            ? "bg-white text-slate-900 shadow-2xs"
                            : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        直前の版との差分
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={viewMode === "preview"}
                        onClick={() => setViewMode("preview")}
                        className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                          viewMode === "preview"
                            ? "bg-white text-slate-900 shadow-2xs"
                            : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        この版の内容
                      </button>
                    </div>

                    <div className="flex items-center gap-2">
                      <a
                        href={api.getFileVersionDownloadUrl(file.id, selectedVersion.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        v{selectedVersion.version_number} をDL
                      </a>
                      <button
                        type="button"
                        disabled={restoring}
                        onClick={() => void handleRestore()}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                        {restoring ? "復元中..." : `v${selectedVersion.version_number} に戻す`}
                      </button>
                    </div>
                  </div>

                  <div className="flex-1 overflow-y-auto p-4 space-y-3">
                    {loadingText || diffState?.kind === "loading" ? (
                      <div className="py-12 text-center text-sm text-slate-400">
                        内容を読み込み中...
                      </div>
                    ) : diffState?.kind === "unavailable" ? (
                      <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 p-8 text-center">
                        <FileText className="h-8 w-8 text-slate-300" aria-hidden="true" />
                        <p className="text-sm font-medium text-slate-700">{diffState.reason}</p>
                        <p className="text-xs text-slate-500">
                          v{selectedVersion.version_number} ・{" "}
                          {formatFileSize(selectedVersion.file_size)} ・{" "}
                          {selectedVersion.content_type} ・ SHA-256:{" "}
                          <span className="font-mono">{selectedVersion.sha256_hash.slice(0, 16)}...</span>
                        </p>
                      </div>
                    ) : diffState?.kind === "preview" ? (
                      <div className="space-y-3">
                        <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
                          <span className="font-semibold text-slate-800">
                            v{selectedVersion.version_number}
                          </span>{" "}
                          ・ 保存日時: {formatJstDateTime(selectedVersion.created_at)} ・ サイズ:{" "}
                          {formatFileSize(selectedVersion.file_size)} ・ SHA-256:{" "}
                          <span className="font-mono">{selectedVersion.sha256_hash.slice(0, 12)}...</span>
                        </div>
                        {!diffState.target ? (
                          <div className="py-8 text-center text-sm text-slate-400">
                            内容を読み込み中...
                          </div>
                        ) : !diffState.target.is_text ? (
                          <p className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500">
                            {diffState.target.reason ||
                              "テキスト系ファイルではないためプレビューを表示できません。"}
                          </p>
                        ) : (
                          <pre
                            aria-label="バージョンのテキスト内容"
                            className="overflow-x-auto rounded-lg border border-slate-200 bg-slate-50 p-4 font-mono text-xs leading-relaxed text-slate-800 whitespace-pre-wrap break-all"
                          >
                            {diffState.target.content || "（空ファイル）"}
                          </pre>
                        )}
                      </div>
                    ) : diffState?.kind === "diff" ? (
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
                          <div>
                            <span className="font-semibold text-rose-700">変更前:</span>{" "}
                            {diffState.oldLabel}
                            <span className="mx-2 text-slate-400">→</span>
                            <span className="font-semibold text-emerald-700">変更後:</span>{" "}
                            {diffState.newLabel}
                          </div>
                          <div className="flex items-center gap-2 font-mono text-[11px]">
                            <span className="rounded bg-emerald-100 px-1.5 py-0.5 font-semibold text-emerald-800">
                              +{diffState.diff.addedCount}
                            </span>
                            <span className="rounded bg-rose-100 px-1.5 py-0.5 font-semibold text-rose-800">
                              -{diffState.diff.removedCount}
                            </span>
                          </div>
                        </div>

                        {!diffState.diff.hasChanges ? (
                          <p className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-xs text-slate-400">
                            内容の差分はありません。
                          </p>
                        ) : (
                          <div
                            aria-label="ファイルの差分"
                            className="overflow-x-auto rounded-lg border border-slate-200 font-mono text-xs"
                          >
                            <table className="w-full border-collapse">
                              <tbody>
                                {diffState.diff.lines.map((line, idx) => {
                                  const rowClass =
                                    line.type === "added"
                                      ? "bg-emerald-50 text-emerald-950"
                                      : line.type === "removed"
                                        ? "bg-rose-50 text-rose-950"
                                        : "bg-white text-slate-700";
                                  const prefix =
                                    line.type === "added"
                                      ? "+"
                                      : line.type === "removed"
                                        ? "-"
                                        : " ";
                                  return (
                                    <tr key={idx} className={rowClass}>
                                      <td className="w-10 select-none border-r border-slate-200/70 px-2 py-0.5 text-right text-[11px] text-slate-400">
                                        {line.oldLineNumber ?? ""}
                                      </td>
                                      <td className="w-10 select-none border-r border-slate-200/70 px-2 py-0.5 text-right text-[11px] text-slate-400">
                                        {line.newLineNumber ?? ""}
                                      </td>
                                      <td className="w-5 select-none px-1.5 py-0.5 text-center font-bold">
                                        {prefix}
                                      </td>
                                      <td className="whitespace-pre-wrap break-all px-2 py-0.5">
                                        {line.text}
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    ) : null}
                  </div>
                </>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
