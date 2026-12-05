import { History, RotateCcw, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { api, ApiError } from "../api/client";
import type { NoteDetail, NoteVersion } from "../types/api";
import { computeLineDiff } from "../utils/diff";
import { formatTrashDateTime } from "../utils/trash";
import { MarkdownView } from "./MarkdownView";

interface NoteVersionHistoryModalProps {
  note: NoteDetail;
  onClose: () => void;
  onRestored: (restored: NoteDetail, versionNumber: number) => Promise<void>;
}

type DiffViewMode = "vs_latest" | "vs_prev" | "preview";

export function NoteVersionHistoryModal({
  note,
  onClose,
  onRestored,
}: NoteVersionHistoryModalProps) {
  const [versions, setVersions] = useState<NoteVersion[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [viewMode, setViewMode] = useState<DiffViewMode>("vs_latest");
  const [restoring, setRestoring] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    void api
      .listNoteVersions(note.id)
      .then((list) => {
        if (!active) return;
        setVersions(list);
        setSelectedId(list[0]?.id ?? null);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof ApiError ? err.message : "変更履歴の取得に失敗しました。");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [note.id]);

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

  const diffPair = useMemo(() => {
    if (!selectedVersion) return null;
    if (viewMode === "vs_latest") {
      return {
        oldLabel: `v${selectedVersion.version_number}（${formatTrashDateTime(selectedVersion.created_at)}）`,
        newLabel: "現在の最新版",
        oldTitle: selectedVersion.title,
        newTitle: note.title,
        diff: computeLineDiff(selectedVersion.content, note.content),
      };
    }
    if (viewMode === "vs_prev") {
      if (!prevVersion) {
        return {
          oldLabel: "（最初の履歴）",
          newLabel: `v${selectedVersion.version_number}`,
          oldTitle: "",
          newTitle: selectedVersion.title,
          diff: computeLineDiff("", selectedVersion.content),
        };
      }
      return {
        oldLabel: `v${prevVersion.version_number}（${formatTrashDateTime(prevVersion.created_at)}）`,
        newLabel: `v${selectedVersion.version_number}（${formatTrashDateTime(selectedVersion.created_at)}）`,
        oldTitle: prevVersion.title,
        newTitle: selectedVersion.title,
        diff: computeLineDiff(prevVersion.content, selectedVersion.content),
      };
    }
    return null;
  }, [selectedVersion, prevVersion, viewMode, note.title, note.content]);

  const handleRestore = async () => {
    if (!selectedVersion) return;
    if (
      !window.confirm(
        `バージョン v${selectedVersion.version_number} の内容に戻しますか？\n（現在の最新版は新しい履歴として自動保存されるため、いつでも元に戻せます）`,
      )
    ) {
      return;
    }
    setRestoring(true);
    setError(null);
    try {
      const restored = await api.restoreNoteVersion(note.id, selectedVersion.id);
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
      aria-label="ノート変更履歴と差分"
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
              <h2 className="truncate text-base font-bold text-slate-900">
                変更履歴・差分: {note.title}
              </h2>
              <p className="text-xs text-slate-500">
                ノート更新前の過去バージョンを確認し、差分比較や復元ができます。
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
            <p>まだ変更履歴はありません。</p>
            <p className="text-xs text-slate-400">
              ノートのタイトルまたは本文を更新すると、変更前の内容が自動でバージョン保存されます。
            </p>
          </div>
        ) : (
          <div className="flex flex-1 min-h-0 flex-col md:flex-row">
            {/* Left: Version List */}
            <aside
              aria-label="バージョン一覧"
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
                            {formatTrashDateTime(v.created_at)}
                          </span>
                        </div>
                        <div className="mt-1 truncate text-xs font-medium text-slate-800">
                          {v.title}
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

                  <div className="flex-1 overflow-y-auto p-4 space-y-3">
                    {viewMode === "preview" ? (
                      <div className="space-y-3">
                        <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
                          <span className="font-semibold text-slate-800">
                            v{selectedVersion.version_number}
                          </span>{" "}
                          ・ 保存日時: {formatTrashDateTime(selectedVersion.created_at)} ・ タイトル:{" "}
                          <span className="font-semibold text-slate-900">
                            {selectedVersion.title}
                          </span>
                        </div>
                        {selectedVersion.content.trim() ? (
                          <div className="rounded-lg border border-slate-200 bg-white p-4">
                            <MarkdownView content={selectedVersion.content} />
                          </div>
                        ) : (
                          <p className="text-xs text-slate-400">（本文なし）</p>
                        )}
                      </div>
                    ) : diffPair ? (
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
                          <div>
                            <span className="font-semibold text-rose-700">変更前:</span>{" "}
                            {diffPair.oldLabel}
                            <span className="mx-2 text-slate-400">→</span>
                            <span className="font-semibold text-emerald-700">変更後:</span>{" "}
                            {diffPair.newLabel}
                          </div>
                          <div className="flex items-center gap-2 font-mono text-[11px]">
                            <span className="rounded bg-emerald-100 px-1.5 py-0.5 font-semibold text-emerald-800">
                              +{diffPair.diff.addedCount}
                            </span>
                            <span className="rounded bg-rose-100 px-1.5 py-0.5 font-semibold text-rose-800">
                              -{diffPair.diff.removedCount}
                            </span>
                          </div>
                        </div>

                        {diffPair.oldTitle !== diffPair.newTitle && (
                          <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs space-y-1">
                            <div className="font-semibold text-amber-900">タイトルの変更</div>
                            <div className="font-mono text-rose-700 line-through">
                              - {diffPair.oldTitle || "（なし）"}
                            </div>
                            <div className="font-mono text-emerald-800">
                              + {diffPair.newTitle || "（なし）"}
                            </div>
                          </div>
                        )}

                        {!diffPair.diff.hasChanges && diffPair.oldTitle === diffPair.newTitle ? (
                          <p className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-xs text-slate-400">
                            内容の差分はありません。
                          </p>
                        ) : (
                          <div
                            aria-label="本文の差分"
                            className="overflow-x-auto rounded-lg border border-slate-200 font-mono text-xs"
                          >
                            <table className="w-full border-collapse">
                              <tbody>
                                {diffPair.diff.lines.map((line, idx) => {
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
