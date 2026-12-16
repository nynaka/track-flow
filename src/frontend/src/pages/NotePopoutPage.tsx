import {
  ArrowLeft,
  BookOpen,
  Download,
  Folder,
  History,
  Keyboard,
  List,
  Pencil,
  Save,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { api, ApiError } from "../api/client";
import { MarkdownEditor } from "../components/MarkdownEditor";
import { MarkdownHelpPanel, type MarkdownHelpTab } from "../components/MarkdownHelpPanel";
import { MarkdownView } from "../components/MarkdownView";
import { NoteVersionHistoryModal } from "../components/NoteVersionHistoryModal";
import type { NoteDetail, NoteTreeResponse } from "../types/api";
import { formatJstDateTime } from "../utils/datetime";
import { hasMarkdownHeadings, resolveEffectiveShowToc } from "../utils/markdown";
import { broadcastNoteUpdated } from "../utils/notePopout";
import { buildNoteTree, type NoteFolderTreeNode } from "../utils/noteTree";

function buildFolderOptions(nodes: readonly NoteFolderTreeNode[], prefix = ""): Array<{ id: number; label: string }> {
  const result: Array<{ id: number; label: string }> = [];
  for (const node of nodes) {
    const label = prefix ? `${prefix} / ${node.folder.name}` : node.folder.name;
    result.push({ id: node.folder.id, label });
    result.push(...buildFolderOptions(node.folders, label));
  }
  return result;
}

export function NotePopoutPage() {
  const { noteId: noteIdParam } = useParams<{ noteId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const noteId = Number(noteIdParam);
  const initialMode = searchParams.get("mode") === "edit" ? "edit" : "view";

  const [note, setNote] = useState<NoteDetail | null>(null);
  const [tree, setTree] = useState<NoteTreeResponse>({ folders: [], notes: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const [mode, setMode] = useState<"view" | "edit">(initialMode);
  const [draftTitle, setDraftTitle] = useState("");
  const [draftContent, setDraftContent] = useState("");
  const [draftFolderId, setDraftFolderId] = useState("");
  const [saving, setSaving] = useState(false);

  const [showToc, setShowToc] = useState(true);
  const hasTocHeadings = useMemo(
    () => hasMarkdownHeadings(note?.content ?? ""),
    [note?.content],
  );
  const effectiveShowToc = resolveEffectiveShowToc(showToc, hasTocHeadings);
  const [activeHelpTab, setActiveHelpTab] = useState<MarkdownHelpTab | null>(null);
  const [showHistoryModal, setShowHistoryModal] = useState(false);

  const folderOptions = useMemo(() => {
    const root = buildNoteTree(tree.folders, tree.notes);
    return buildFolderOptions(root.folders);
  }, [tree]);

  const loadNote = useCallback(async () => {
    if (!Number.isFinite(noteId) || noteId <= 0) {
      setError("無効なノート ID です。");
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [detail, treeData] = await Promise.all([api.getNote(noteId), api.getNoteTree()]);
      setNote(detail);
      setTree(treeData);
      setDraftTitle(detail.title);
      setDraftContent(detail.content);
      setDraftFolderId(detail.folder_id !== null ? String(detail.folder_id) : "");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "ノートの読み込みに失敗しました。");
    } finally {
      setLoading(false);
    }
  }, [noteId]);

  useEffect(() => {
    void loadNote();
  }, [loadNote]);

  useEffect(() => {
    if (note) {
      document.title = `${note.title} - track-flow`;
    }
    return () => {
      document.title = "track-flow";
    };
  }, [note]);

  const startEdit = () => {
    if (!note) return;
    setError(null);
    setStatusMessage(null);
    setDraftTitle(note.title);
    setDraftContent(note.content);
    setDraftFolderId(note.folder_id !== null ? String(note.folder_id) : "");
    setActiveHelpTab(null);
    setMode("edit");
    setSearchParams({ mode: "edit" }, { replace: true });
  };

  const cancelEdit = () => {
    setMode("view");
    setActiveHelpTab(null);
    setSearchParams({}, { replace: true });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!note || !draftTitle.trim()) return;
    setSaving(true);
    setError(null);
    setStatusMessage(null);
    try {
      const folderId = draftFolderId ? Number(draftFolderId) : null;
      const updated = await api.updateNote(note.id, {
        title: draftTitle.trim(),
        content: draftContent,
        folder_id: folderId,
      });
      setNote(updated);
      setMode("view");
      setActiveHelpTab(null);
      setSearchParams({}, { replace: true });
      setStatusMessage("ノートを保存しました。");
      broadcastNoteUpdated(updated.id);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "ノートの保存に失敗しました。");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-xs font-extrabold text-white">
              TF
            </span>
            <div className="min-w-0">
              {note && note.ancestors.length > 0 && (
                <div className="flex flex-wrap items-center gap-1 text-[11px] text-slate-500">
                  {note.ancestors.map((anc, idx) => (
                    <span key={anc.id} className="inline-flex items-center gap-1">
                      {idx > 0 && <span>/</span>}
                      <Folder className="h-3 w-3 text-amber-500" aria-hidden="true" />
                      <span>{anc.name}</span>
                    </span>
                  ))}
                </div>
              )}
              <h1 className="truncate text-base font-bold text-slate-900">
                {note ? note.title : "ノート"}
              </h1>
              {note && (
                <p className="text-[11px] text-slate-500">
                  最終更新: {formatJstDateTime(note.updated_at)}
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {note && mode === "view" && (
              <>
                <button
                  type="button"
                  disabled={!hasTocHeadings}
                  aria-pressed={effectiveShowToc}
                  onClick={() => setShowToc((prev) => !prev)}
                  title={
                    hasTocHeadings
                      ? effectiveShowToc
                        ? "目次を非表示にする"
                        : "目次を表示する"
                      : "見出しがないため目次は自動でオフになっています"
                  }
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                    effectiveShowToc
                      ? "border-blue-300 bg-blue-50 text-blue-700"
                      : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  <List className="h-3.5 w-3.5" aria-hidden="true" />
                  目次
                </button>
                <button
                  type="button"
                  onClick={() => setShowHistoryModal(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <History className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
                  履歴 ({note.version_count ?? 0})
                </button>
                <button
                  type="button"
                  onClick={startEdit}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700"
                >
                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                  編集
                </button>
                <a
                  href={api.getNoteDownloadUrl(note.id)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  MD
                </a>
              </>
            )}
            <Link
              to={Number.isFinite(noteId) && noteId > 0 ? `/notes?noteId=${noteId}` : "/notes"}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              通常画面
            </Link>
          </div>
        </div>
      </header>

      <main className="flex flex-1 flex-col px-4 py-5 sm:px-6 lg:px-8">
        {error && (
          <div
            role="alert"
            className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
          >
            {error}
          </div>
        )}
        {statusMessage && (
          <div
            role="status"
            className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800"
          >
            {statusMessage}
          </div>
        )}

        {loading ? (
          <div className="flex flex-1 items-center justify-center text-sm text-slate-400">
            読み込み中...
          </div>
        ) : !note ? (
          <div className="flex flex-1 items-center justify-center text-sm text-slate-500">
            ノートが見つかりませんでした。
          </div>
        ) : mode === "edit" ? (
          <form
            onSubmit={handleSave}
            className="flex flex-1 flex-col space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
          >
            <div className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-200 pb-3">
              <div className="grid flex-1 grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-semibold text-slate-700">表題 *</label>
                  <input
                    type="text"
                    required
                    value={draftTitle}
                    onChange={(e) => setDraftTitle(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    格納フォルダ
                  </label>
                  <select
                    value={draftFolderId}
                    onChange={(e) => setDraftFolderId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                  >
                    <option value="">なし（トップ直下）</option>
                    {folderOptions.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={cancelEdit}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  キャンセル
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  <Save className="h-4 w-4" aria-hidden="true" />
                  {saving ? "保存中..." : "保存"}
                </button>
              </div>
            </div>

            <div className="flex flex-1 flex-col gap-4 lg:flex-row lg:items-start">
              <div className="min-w-0 flex-1">
                <MarkdownEditor
                  label="内容（Markdown / Mermaid 対応）"
                  defaultMode="split"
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
                  value={draftContent}
                  onChange={setDraftContent}
                  rows={24}
                  textareaClassName="min-h-[68vh] resize-y"
                  previewClassName="min-h-[68vh]"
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
          </form>
        ) : (
          <article className="flex-1 rounded-xl border border-slate-200 bg-white p-6 shadow-xs sm:p-8">
            <MarkdownView
              content={note.content}
              showToc={effectiveShowToc}
              emptyMessage="ノートの内容はまだ記述されていません。「編集」から記述できます。"
            />
          </article>
        )}
      </main>

      {showHistoryModal && note && (
        <NoteVersionHistoryModal
          note={note}
          onClose={() => setShowHistoryModal(false)}
          onRestored={async (restored, versionNumber) => {
            setNote(restored);
            setMode("view");
            setStatusMessage(`バージョン v${versionNumber} の内容に復元しました。`);
            broadcastNoteUpdated(restored.id);
          }}
        />
      )}
    </div>
  );
}
