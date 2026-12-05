import { ArrowRightCircle, CheckCircle2, Edit3, ExternalLink, Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api, ApiError } from "../api/client";
import type {
  ActionTarget,
  CommentTag,
  KptCommentItem,
  Retrospective,
  RetrospectiveAction,
  TaskRetrospectiveBoard,
  TaskSummary,
} from "../types/api";
import {
  ACTION_TARGET_ACTIVE_BUTTON_CLASSES,
  ACTION_TARGET_BADGE_CLASSES,
  ACTION_TARGET_LABELS,
  ACTION_TARGET_ORDER,
  COMMENT_TAG_BADGE_CLASSES,
  COMMENT_TAG_COLUMN_HEADER_CLASSES,
  COMMENT_TAG_DESCRIPTIONS,
  COMMENT_TAG_LABELS,
  defaultActionTargetsForTag,
  deriveActionTitleFromComment,
  groupKptCommentsByTag,
  todayIsoDate,
  toggleOrderedSelection,
} from "../utils/ledger";
import { MarkdownEditor } from "./MarkdownEditor";
import { MarkdownView } from "./MarkdownView";

type ColumnKey = CommentTag | "action";
type ColumnFilterMode = "unprocessed" | "processed";
type BoardTab = "kpt" | "knowledge" | "action";

const KPT_TAGS: readonly CommentTag[] = ["keep", "problem", "try"];

const DEFAULT_COLUMN_FILTERS: Record<ColumnKey, ColumnFilterMode> = {
  keep: "unprocessed",
  problem: "unprocessed",
  try: "unprocessed",
  knowledge: "unprocessed",
  action: "unprocessed",
};

interface RetrospectiveKanbanTabProps {
  tasks: TaskSummary[];
  retrospectives: Retrospective[];
  initialTaskId: number | null;
  onTaskSelected: (taskId: number) => void;
  onChanged: () => Promise<void>;
  onError: (message: string | null) => void;
  onNotice: (message: string | null) => void;
}

export function RetrospectiveKanbanTab({
  tasks,
  retrospectives,
  initialTaskId,
  onTaskSelected,
  onChanged,
  onError,
  onNotice,
}: RetrospectiveKanbanTabProps) {
  const [selectedTaskId, setSelectedTaskId] = useState<number | null>(initialTaskId);
  const [board, setBoard] = useState<TaskRetrospectiveBoard | null>(null);
  const [loadingBoard, setLoadingBoard] = useState(false);

  // Per-column unprocessed / processed filter (default: unprocessed)
  const [columnFilters, setColumnFilters] =
    useState<Record<ColumnKey, ColumnFilterMode>>(DEFAULT_COLUMN_FILTERS);
  const [activeBoardTab, setActiveBoardTab] = useState<BoardTab>("kpt");

  // Retrospective metadata edit
  const [editingMeta, setEditingMeta] = useState(false);
  const [metaTitle, setMetaTitle] = useState("");
  const [metaDate, setMetaDate] = useState("");
  const [metaContent, setMetaContent] = useState("");

  // Action create/edit state
  const [showActionForm, setShowActionForm] = useState(false);
  const [editingActionId, setEditingActionId] = useState<number | null>(null);
  const [actionTitle, setActionTitle] = useState("");
  const [actionDesc, setActionDesc] = useState("");
  const [actionTargets, setActionTargets] = useState<ActionTarget[]>(["lesson"]);
  const [savingAction, setSavingAction] = useState(false);
  const [pendingCheckComment, setPendingCheckComment] = useState<{
    comment_type: KptCommentItem["comment_type"];
    comment_id: number;
  } | null>(null);

  // Quick copy from K/P/T/Knowledge card to Action
  const [copyCardKey, setCopyCardKey] = useState<string | null>(null);
  const [copyTargets, setCopyTargets] = useState<ActionTarget[]>(["lesson"]);
  const [copyMarkProcessed, setCopyMarkProcessed] = useState(true);
  const [copyingToAction, setCopyingToAction] = useState(false);

  // Sync initialTaskId when URL query changes or tasks load
  useEffect(() => {
    if (initialTaskId !== null) {
      setSelectedTaskId(initialTaskId);
      return;
    }
    if (selectedTaskId === null && tasks.length > 0) {
      const firstRetroTaskId = retrospectives.find((r) => r.task_id !== null)?.task_id ?? null;
      const fallback = firstRetroTaskId ?? tasks[0].id;
      setSelectedTaskId(fallback);
    }
  }, [initialTaskId, tasks, retrospectives, selectedTaskId]);

  const loadBoard = useCallback(
    async (taskId: number) => {
      setLoadingBoard(true);
      onError(null);
      try {
        const data = await api.getTaskRetrospectiveBoard(taskId);
        setBoard(data);
        if (data.retrospective) {
          setMetaTitle(data.retrospective.title);
          setMetaDate(data.retrospective.retrospective_date ?? "");
          setMetaContent(data.retrospective.content);
        } else {
          setMetaTitle(`${data.task_title} の振り返り`);
          setMetaDate(todayIsoDate());
          setMetaContent("");
        }
      } catch (err) {
        onError(err instanceof ApiError ? err.message : "振り返りボードの取得に失敗しました。");
      } finally {
        setLoadingBoard(false);
      }
    },
    [onError],
  );

  useEffect(() => {
    if (selectedTaskId !== null) {
      setEditingMeta(false);
      setShowActionForm(false);
      setEditingActionId(null);
      setCopyCardKey(null);
      setPendingCheckComment(null);
      void loadBoard(selectedTaskId);
    }
  }, [selectedTaskId, loadBoard]);

  const groupedComments = useMemo(
    () => groupKptCommentsByTag(board?.kpt_comments ?? []),
    [board],
  );

  const retroTaskIdSet = useMemo(
    () => new Set(retrospectives.map((r) => r.task_id).filter((id): id is number => id !== null)),
    [retrospectives],
  );

  const setColumnFilter = (key: ColumnKey, mode: ColumnFilterMode) => {
    setColumnFilters((prev) => ({ ...prev, [key]: mode }));
  };

  const ensureRetrospectiveId = async (): Promise<number | null> => {
    if (!selectedTaskId) return null;
    if (board?.retrospective) return board.retrospective.id;
    const ensured = await api.ensureTaskRetrospectiveBoard(selectedTaskId);
    setBoard(ensured);
    await onChanged();
    return ensured.retrospective?.id ?? null;
  };

  const handleToggleCommentCheck = async (comment: KptCommentItem) => {
    if (!selectedTaskId) return;
    onError(null);
    try {
      const retroId = await ensureRetrospectiveId();
      if (retroId === null) return;
      await api.toggleRetrospectiveCommentCheck(retroId, {
        comment_type: comment.comment_type,
        comment_id: comment.comment_id,
        checked: !comment.checked_in_current,
      });
      await loadBoard(selectedTaskId);
    } catch (err) {
      onError(err instanceof ApiError ? err.message : "チェック状態の更新に失敗しました。");
    }
  };

  const handleToggleActionCompleted = async (action: RetrospectiveAction) => {
    if (!selectedTaskId) return;
    onError(null);
    try {
      await api.updateRetrospectiveActionFlags(action.id, {
        is_completed: !action.is_completed,
      });
      await loadBoard(selectedTaskId);
      await onChanged();
    } catch (err) {
      onError(err instanceof ApiError ? err.message : "Action の処理済み状態更新に失敗しました。");
    }
  };

  const handleSaveMeta = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTaskId || !metaTitle.trim()) return;
    onError(null);
    try {
      const retroId = await ensureRetrospectiveId();
      if (retroId === null) return;
      await api.updateRetrospective(retroId, {
        title: metaTitle.trim(),
        retrospective_date: metaDate || null,
        content: metaContent,
      });
      setEditingMeta(false);
      onNotice("振り返り情報を保存しました。");
      await loadBoard(selectedTaskId);
      await onChanged();
    } catch (err) {
      onError(err instanceof ApiError ? err.message : "振り返り情報の保存に失敗しました。");
    }
  };

  const handleDeleteRetrospective = async () => {
    if (!board?.retrospective || !selectedTaskId) return;
    if (!window.confirm("このタスクの振り返りと登録済み Action を削除しますか？")) return;
    onError(null);
    try {
      await api.deleteRetrospective(board.retrospective.id);
      onNotice("振り返りを削除しました。");
      await loadBoard(selectedTaskId);
      await onChanged();
    } catch (err) {
      onError(err instanceof ApiError ? err.message : "振り返りの削除に失敗しました。");
    }
  };

  const openCreateAction = () => {
    setEditingActionId(null);
    setPendingCheckComment(null);
    setActionTitle("");
    setActionDesc("");
    setActionTargets(["lesson"]);
    setShowActionForm(true);
  };

  const openEditAction = (action: RetrospectiveAction) => {
    setEditingActionId(action.id);
    setPendingCheckComment(null);
    setActionTitle(action.title);
    setActionDesc(action.description);
    setActionTargets(action.targets);
    setShowActionForm(true);
  };

  const openCopyPanel = (cardKey: string, tag: CommentTag) => {
    if (copyCardKey === cardKey) {
      setCopyCardKey(null);
      return;
    }
    setCopyCardKey(cardKey);
    setCopyTargets(defaultActionTargetsForTag(tag));
    setCopyMarkProcessed(true);
  };

  const handleQuickCopyToAction = async (comment: KptCommentItem) => {
    if (!selectedTaskId) return;
    setCopyingToAction(true);
    onError(null);
    try {
      const retroId = await ensureRetrospectiveId();
      if (retroId === null) return;
      const derivedTitle = deriveActionTitleFromComment(comment.body);
      await api.createRetrospectiveAction(retroId, {
        title: derivedTitle,
        description: comment.body,
        targets: copyTargets,
      });
      if (copyMarkProcessed && !comment.checked_in_current) {
        await api.toggleRetrospectiveCommentCheck(retroId, {
          comment_type: comment.comment_type,
          comment_id: comment.comment_id,
          checked: true,
        });
      }
      setCopyCardKey(null);
      onNotice(
        copyMarkProcessed
          ? `「${derivedTitle}」を Action にコピーし、元の項目を処理済みにしました。`
          : `「${derivedTitle}」を Action にコピーしました。`,
      );
      await loadBoard(selectedTaskId);
      await onChanged();
    } catch (err) {
      onError(err instanceof ApiError ? err.message : "Action へのコピーに失敗しました。");
    } finally {
      setCopyingToAction(false);
    }
  };

  const handleEditCopyToAction = (comment: KptCommentItem) => {
    setEditingActionId(null);
    setActionTitle(deriveActionTitleFromComment(comment.body));
    setActionDesc(comment.body);
    setActionTargets([...copyTargets]);
    setPendingCheckComment(
      copyMarkProcessed && !comment.checked_in_current
        ? { comment_type: comment.comment_type, comment_id: comment.comment_id }
        : null,
    );
    setCopyCardKey(null);
    setShowActionForm(true);
    setActiveBoardTab("action");
  };

  const handleSubmitAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTaskId || !actionTitle.trim()) return;
    setSavingAction(true);
    onError(null);
    try {
      if (editingActionId !== null) {
        await api.updateRetrospectiveAction(editingActionId, {
          title: actionTitle.trim(),
          description: actionDesc,
          targets: actionTargets,
        });
        onNotice("Action を更新しました。");
      } else {
        const retroId = await ensureRetrospectiveId();
        if (retroId === null) return;
        await api.createRetrospectiveAction(retroId, {
          title: actionTitle.trim(),
          description: actionDesc,
          targets: actionTargets,
        });
        if (pendingCheckComment) {
          await api.toggleRetrospectiveCommentCheck(retroId, {
            comment_type: pendingCheckComment.comment_type,
            comment_id: pendingCheckComment.comment_id,
            checked: true,
          });
        }
        onNotice(
          pendingCheckComment
            ? "Action を登録し、元の項目を処理済みにしました。"
            : "Action を登録しました。",
        );
      }
      setShowActionForm(false);
      setEditingActionId(null);
      setPendingCheckComment(null);
      await loadBoard(selectedTaskId);
      await onChanged();
    } catch (err) {
      onError(err instanceof ApiError ? err.message : "Action の保存に失敗しました。");
    } finally {
      setSavingAction(false);
    }
  };

  const handleDeleteAction = async (actionId: number) => {
    if (!selectedTaskId) return;
    if (!window.confirm("この Action を削除しますか？")) return;
    onError(null);
    try {
      await api.deleteRetrospectiveAction(actionId);
      onNotice("Action を削除しました。");
      await loadBoard(selectedTaskId);
      await onChanged();
    } catch (err) {
      onError(err instanceof ApiError ? err.message : "Action の削除に失敗しました。");
    }
  };

  if (tasks.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
        タスクがまだ登録されていません。先にタスクを作成すると KPTA 振り返りボードを利用できます。
      </div>
    );
  }

  const allActions = board?.actions ?? [];
  const unprocessedActions = allActions.filter((a) => !a.is_completed);
  const processedActions = allActions.filter((a) => Boolean(a.is_completed));
  const visibleActions =
    columnFilters.action === "unprocessed" ? unprocessedActions : processedActions;

  const kptUnprocessedCount = KPT_TAGS.reduce(
    (sum, tag) => sum + groupedComments[tag].filter((c) => !c.checked_in_current).length,
    0,
  );
  const kptTotalCount = KPT_TAGS.reduce((sum, tag) => sum + groupedComments[tag].length, 0);
  const knowledgeUnprocessedCount = groupedComments.knowledge.filter(
    (c) => !c.checked_in_current,
  ).length;
  const knowledgeTotalCount = groupedComments.knowledge.length;

  const renderCommentColumn = (tag: CommentTag) => {
    const allItems = groupedComments[tag];
    const unprocessedItems = allItems.filter((c) => !c.checked_in_current);
    const processedItems = allItems.filter((c) => c.checked_in_current);
    const filterMode = columnFilters[tag];
    const visibleItems = filterMode === "unprocessed" ? unprocessedItems : processedItems;

    return (
      <section
        key={tag}
        aria-label={`${COMMENT_TAG_LABELS[tag]} カラム`}
        className="flex flex-col rounded-xl border border-slate-200 bg-slate-50/70 overflow-hidden"
      >
        <header
          className={`px-3 py-2.5 border-b border-slate-200 space-y-2 ${COMMENT_TAG_COLUMN_HEADER_CLASSES[tag]}`}
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900">{COMMENT_TAG_LABELS[tag]}</h3>
            <span className="rounded-full bg-white/90 px-2 py-0.5 text-xs font-semibold text-slate-700 shadow-2xs">
              {visibleItems.length} / {allItems.length}
            </span>
          </div>
          <p className="text-[11px] text-slate-600">{COMMENT_TAG_DESCRIPTIONS[tag]}</p>

          {/* Per-column unprocessed / processed switcher */}
          <div
            role="group"
            aria-label={`${COMMENT_TAG_LABELS[tag]} 表示切替`}
            className="grid grid-cols-2 gap-1 rounded-lg bg-white/80 p-0.5 border border-slate-200/80"
          >
            <button
              type="button"
              aria-pressed={filterMode === "unprocessed"}
              onClick={() => setColumnFilter(tag, "unprocessed")}
              className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                filterMode === "unprocessed"
                  ? "bg-slate-800 text-white shadow-2xs"
                  : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              未処理 ({unprocessedItems.length})
            </button>
            <button
              type="button"
              aria-pressed={filterMode === "processed"}
              onClick={() => setColumnFilter(tag, "processed")}
              className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                filterMode === "processed"
                  ? "bg-emerald-600 text-white shadow-2xs"
                  : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              処理済み ({processedItems.length})
            </button>
          </div>
        </header>

        <div className="flex-1 space-y-2.5 p-2.5">
          {visibleItems.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-400">
              {filterMode === "unprocessed"
                ? "未処理の項目はありません"
                : "処理済みの項目はありません"}
            </p>
          ) : (
            visibleItems.map((comment) => {
              const checkedInChild = comment.checked_in_descendants.length > 0;
              const cardBg = comment.checked_in_current
                ? "border-emerald-300 bg-emerald-50/80"
                : checkedInChild
                  ? "border-amber-300 bg-amber-50/80"
                  : "border-slate-200 bg-white";

              const cardKey = `${tag}-${comment.comment_type}-${comment.comment_id}`;
              const isCopyOpen = copyCardKey === cardKey;

              return (
                <article
                  key={cardKey}
                  className={`rounded-lg border p-2.5 shadow-2xs space-y-2 transition-colors ${cardBg}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1 text-[11px]">
                        <Link
                          to={
                            comment.work_item_id
                              ? `/tasks/${comment.task_id}?workItemId=${comment.work_item_id}`
                              : `/tasks/${comment.task_id}`
                          }
                          className="font-medium text-blue-700 hover:underline truncate max-w-full"
                        >
                          {comment.is_descendant
                            ? `子: ${comment.task_title}`
                            : comment.task_title}
                          {comment.work_item_title ? ` / ${comment.work_item_title}` : ""}
                        </Link>
                      </div>
                      {comment.tags.length > 1 && (
                        <div className="flex flex-wrap gap-1">
                          {comment.tags.map((t) => (
                            <span
                              key={t}
                              className={`rounded border px-1 py-0 text-[10px] font-semibold ${COMMENT_TAG_BADGE_CLASSES[t]}`}
                            >
                              {COMMENT_TAG_LABELS[t]}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    <label className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-slate-600 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={comment.checked_in_current}
                        onChange={() => void handleToggleCommentCheck(comment)}
                        aria-label={`${COMMENT_TAG_LABELS[tag]}項目を処理済みにする`}
                        className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                      />
                      <span>処理済</span>
                    </label>
                  </div>

                  <div className="text-xs text-slate-800">
                    <MarkdownView content={comment.body} />
                  </div>

                  {/* Copy to Action trigger & inline target chooser */}
                  <div className="pt-1 border-t border-slate-200/60 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <div className="flex flex-wrap gap-1">
                        {comment.checked_in_current && (
                          <span className="inline-flex items-center gap-0.5 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                            処理済み
                          </span>
                        )}
                        {comment.checked_in_descendants.map((ref) => (
                          <span
                            key={ref.retrospective_id}
                            className="inline-flex items-center gap-0.5 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900"
                          >
                            子タスクで処理済み: {ref.task_title ?? `#${ref.task_id}`}
                          </span>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={() => openCopyPanel(cardKey, tag)}
                        className="inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50/80 px-2 py-0.5 text-[11px] font-medium text-indigo-700 hover:bg-indigo-100"
                      >
                        <ArrowRightCircle className="h-3 w-3" aria-hidden="true" />
                        Actionへコピー
                      </button>
                    </div>

                    {isCopyOpen && (
                      <div
                        role="region"
                        aria-label="Actionコピー先選択"
                        className="rounded-lg border border-indigo-200 bg-white p-2.5 shadow-xs space-y-2"
                      >
                        <div className="text-[11px] font-semibold text-indigo-900">
                          コピー先の分類を選択（複数可）
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {ACTION_TARGET_ORDER.map((t) => {
                            const active = copyTargets.includes(t);
                            return (
                              <button
                                key={t}
                                type="button"
                                aria-pressed={active}
                                onClick={() =>
                                  setCopyTargets(
                                    toggleOrderedSelection(copyTargets, t, ACTION_TARGET_ORDER),
                                  )
                                }
                                className={`rounded border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                                  active
                                    ? ACTION_TARGET_ACTIVE_BUTTON_CLASSES[t]
                                    : "border-slate-300 bg-white text-slate-600 hover:bg-slate-50"
                                }`}
                              >
                                {ACTION_TARGET_LABELS[t]}
                              </button>
                            );
                          })}
                        </div>
                        {!comment.checked_in_current && (
                          <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 cursor-pointer select-none">
                            <input
                              type="checkbox"
                              checked={copyMarkProcessed}
                              onChange={(e) => setCopyMarkProcessed(e.target.checked)}
                              className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                            />
                            コピーと同時に処理済みにする
                          </label>
                        )}
                        <div className="flex flex-wrap justify-end gap-1.5 pt-1">
                          <button
                            type="button"
                            onClick={() => setCopyCardKey(null)}
                            className="rounded border border-slate-300 px-2 py-0.5 text-[11px] text-slate-600 hover:bg-slate-50"
                          >
                            キャンセル
                          </button>
                          <button
                            type="button"
                            onClick={() => handleEditCopyToAction(comment)}
                            className="rounded border border-indigo-300 bg-white px-2 py-0.5 text-[11px] font-medium text-indigo-700 hover:bg-indigo-50"
                          >
                            編集してコピー
                          </button>
                          <button
                            type="button"
                            disabled={copyingToAction}
                            onClick={() => void handleQuickCopyToAction(comment)}
                            className="rounded bg-indigo-600 px-2.5 py-0.5 text-[11px] font-medium text-white hover:bg-indigo-700 disabled:opacity-40"
                          >
                            {copyingToAction ? "コピー中..." : "そのままコピー"}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </article>
              );
            })
          )}
        </div>
      </section>
    );
  };

  return (
    <div className="space-y-4">
      {/* Task Selector & Header Bar */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="retro-task-select" className="text-xs font-semibold text-slate-700">
              対象タスク:
            </label>
            <select
              id="retro-task-select"
              value={selectedTaskId ?? ""}
              onChange={(e) => {
                const nextId = Number(e.target.value);
                if (Number.isInteger(nextId) && nextId > 0) {
                  setSelectedTaskId(nextId);
                  onTaskSelected(nextId);
                }
              }}
              className="min-w-[260px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-900"
            >
              {tasks.map((t) => (
                <option key={t.id} value={t.id}>
                  #{t.id} {t.title} {retroTaskIdSet.has(t.id) ? "（振り返り済）" : ""}
                </option>
              ))}
            </select>
            {selectedTaskId !== null && (
              <Link
                to={`/tasks/${selectedTaskId}`}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-700 hover:bg-slate-50"
              >
                タスク詳細へ
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {board?.retrospective ? (
              <>
                <span className="text-xs text-slate-500">
                  実施日: {board.retrospective.retrospective_date ?? "未設定"}
                </span>
                <button
                  type="button"
                  onClick={() => setEditingMeta((prev) => !prev)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                  振り返り情報編集
                </button>
                <button
                  type="button"
                  onClick={() => void handleDeleteRetrospective()}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  削除
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => void ensureRetrospectiveId()}
                className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                このタスクの振り返りを開始
              </button>
            )}
          </div>
        </div>

        {/* Legend for checked comment card backgrounds */}
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500 border-t border-slate-100 pt-2">
          <span>
            ※ 各カラムはデフォルトで「未処理」を表示します。ヘッダーから種別ごとに未処理／処理済みを切り替えられます。
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-3 w-3 rounded border border-emerald-300 bg-emerald-50" />
            このタスクで処理済み
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-3 w-3 rounded border border-amber-300 bg-amber-50" />
            子タスクで処理済み
          </span>
        </div>

        {editingMeta && (
          <form
            onSubmit={handleSaveMeta}
            className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-3"
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700">タイトル *</label>
                <input
                  type="text"
                  required
                  value={metaTitle}
                  onChange={(e) => setMetaTitle(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">実施日</label>
                <input
                  type="date"
                  value={metaDate}
                  onChange={(e) => setMetaDate(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                />
              </div>
            </div>
            <MarkdownEditor
              label="補足メモ（任意・Markdown）"
              value={metaContent}
              onChange={setMetaContent}
              rows={3}
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingMeta(false)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-700"
              >
                キャンセル
              </button>
              <button
                type="submit"
                className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700"
              >
                保存
              </button>
            </div>
          </form>
        )}
      </div>

      {/* KPT / Knowledge / Action Board Tabs */}
      {loadingBoard && !board ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-400">
          読み込み中...
        </div>
      ) : (
        <div className="space-y-3">
          <div
            role="tablist"
            aria-label="振り返りボード表示切替"
            className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xs"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeBoardTab === "kpt"}
              onClick={() => setActiveBoardTab("kpt")}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                activeBoardTab === "kpt"
                  ? "bg-slate-900 text-white shadow-2xs"
                  : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              <span>KPT（Keep / Problem / Try）</span>
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                  activeBoardTab === "kpt"
                    ? "bg-white/20 text-white"
                    : "bg-slate-100 text-slate-700"
                }`}
              >
                未処理 {kptUnprocessedCount} / {kptTotalCount}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeBoardTab === "knowledge"}
              onClick={() => setActiveBoardTab("knowledge")}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500 ${
                activeBoardTab === "knowledge"
                  ? "bg-purple-600 text-white shadow-2xs"
                  : "text-slate-600 hover:bg-purple-50 hover:text-purple-800"
              }`}
            >
              <span>Knowledge</span>
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                  activeBoardTab === "knowledge"
                    ? "bg-white/20 text-white"
                    : "bg-purple-50 text-purple-700"
                }`}
              >
                未処理 {knowledgeUnprocessedCount} / {knowledgeTotalCount}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeBoardTab === "action"}
              onClick={() => setActiveBoardTab("action")}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                activeBoardTab === "action"
                  ? "bg-indigo-600 text-white shadow-2xs"
                  : "text-slate-600 hover:bg-indigo-50 hover:text-indigo-800"
              }`}
            >
              <span>Action</span>
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                  activeBoardTab === "action"
                    ? "bg-white/20 text-white"
                    : "bg-indigo-50 text-indigo-700"
                }`}
              >
                未処理 {unprocessedActions.length} / {allActions.length}
              </span>
            </button>
          </div>

          {activeBoardTab === "kpt" && (
            <div
              role="tabpanel"
              aria-label="KPT ボード"
              className="grid grid-cols-1 gap-3 lg:grid-cols-3"
            >
              {KPT_TAGS.map((tag) => renderCommentColumn(tag))}
            </div>
          )}

          {activeBoardTab === "knowledge" && (
            <div role="tabpanel" aria-label="Knowledge ボード">
              {renderCommentColumn("knowledge")}
            </div>
          )}

          {activeBoardTab === "action" && (
            <div role="tabpanel" aria-label="Action ボード">
              {/* Action Column */}
              <section
                aria-label="Action カラム"
                className="flex flex-col rounded-xl border border-indigo-200 bg-indigo-50/40 overflow-hidden"
              >
            <header className="border-t-4 border-t-indigo-600 border-b border-indigo-200 bg-indigo-50 px-3 py-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900">Action</h3>
                <div className="flex items-center gap-1.5">
                  <span className="rounded-full bg-white/90 px-2 py-0.5 text-xs font-semibold text-indigo-700 shadow-2xs">
                    {visibleActions.length} / {allActions.length}
                  </span>
                  <button
                    type="button"
                    onClick={openCreateAction}
                    aria-label="Action を追加"
                    className="inline-flex items-center gap-0.5 rounded-md bg-indigo-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-indigo-700"
                  >
                    <Plus className="h-3 w-3" aria-hidden="true" />
                    追加
                  </button>
                </div>
              </div>
              <p className="text-[11px] text-slate-600">
                振り返り結果のアクション（各台帳・ノートの候補へ連携）
              </p>

              {/* Action unprocessed / processed switcher */}
              <div
                role="group"
                aria-label="Action 表示切替"
                className="grid grid-cols-2 gap-1 rounded-lg bg-white/80 p-0.5 border border-indigo-200/80"
              >
                <button
                  type="button"
                  aria-pressed={columnFilters.action === "unprocessed"}
                  onClick={() => setColumnFilter("action", "unprocessed")}
                  className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                    columnFilters.action === "unprocessed"
                      ? "bg-indigo-600 text-white shadow-2xs"
                      : "text-slate-600 hover:bg-indigo-100/60"
                  }`}
                >
                  未処理 ({unprocessedActions.length})
                </button>
                <button
                  type="button"
                  aria-pressed={columnFilters.action === "processed"}
                  onClick={() => setColumnFilter("action", "processed")}
                  className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                    columnFilters.action === "processed"
                      ? "bg-emerald-600 text-white shadow-2xs"
                      : "text-slate-600 hover:bg-indigo-100/60"
                  }`}
                >
                  処理済み ({processedActions.length})
                </button>
              </div>
            </header>

            <div className="flex-1 space-y-2.5 p-2.5">
              {showActionForm && (
                <form
                  onSubmit={handleSubmitAction}
                  className="rounded-lg border border-indigo-300 bg-white p-3 shadow-xs space-y-2.5"
                >
                  <div className="text-xs font-bold text-indigo-900">
                    {editingActionId !== null ? "Action を編集" : "新規 Action 登録"}
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-700">
                      タイトル *
                    </label>
                    <input
                      type="text"
                      required
                      value={actionTitle}
                      onChange={(e) => setActionTitle(e.target.value)}
                      placeholder="例: 冪等性チェックを詳細設計チェックリストに追加"
                      className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <span className="block text-[11px] font-medium text-slate-700 mb-1">
                      分類（登録候補先・複数選択可）
                    </span>
                    <div className="flex flex-wrap gap-1">
                      {ACTION_TARGET_ORDER.map((t) => {
                        const active = actionTargets.includes(t);
                        return (
                          <button
                            key={t}
                            type="button"
                            aria-pressed={active}
                            onClick={() =>
                              setActionTargets(
                                toggleOrderedSelection(actionTargets, t, ACTION_TARGET_ORDER),
                              )
                            }
                            className={`rounded border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                              active
                                ? ACTION_TARGET_ACTIVE_BUTTON_CLASSES[t]
                                : "border-slate-300 bg-white text-slate-600 hover:bg-slate-50"
                            }`}
                          >
                            {ACTION_TARGET_LABELS[t]}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <MarkdownEditor
                    label="詳細（Markdown）"
                    value={actionDesc}
                    onChange={setActionDesc}
                    rows={5}
                  />
                  <div className="flex justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setShowActionForm(false);
                        setEditingActionId(null);
                      }}
                      className="rounded-md border border-slate-300 px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-50"
                    >
                      キャンセル
                    </button>
                    <button
                      type="submit"
                      disabled={savingAction || !actionTitle.trim()}
                      className="rounded-md bg-indigo-600 px-3 py-1 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-40"
                    >
                      {savingAction ? "保存中..." : "保存"}
                    </button>
                  </div>
                </form>
              )}

              {visibleActions.length === 0 && !showActionForm ? (
                <p className="py-6 text-center text-xs text-slate-400">
                  {columnFilters.action === "unprocessed"
                    ? "未処理の Action はありません"
                    : "処理済みの Action はありません"}
                </p>
              ) : (
                visibleActions.map((act) => (
                  <article
                    key={act.id}
                    className={`rounded-lg border p-2.5 shadow-2xs space-y-2 transition-colors ${
                      act.is_completed
                        ? "border-emerald-300 bg-emerald-50/80"
                        : "border-indigo-200 bg-white"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <h4 className="text-xs font-bold text-slate-900">{act.title}</h4>
                      <div className="flex shrink-0 items-center gap-1">
                        <label className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 cursor-pointer select-none mr-1">
                          <input
                            type="checkbox"
                            checked={Boolean(act.is_completed)}
                            onChange={() => void handleToggleActionCompleted(act)}
                            aria-label="Action項目を処理済みにする"
                            className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                          />
                          <span>処理済</span>
                        </label>
                        <button
                          type="button"
                          onClick={() => openEditAction(act)}
                          aria-label="Action を編集"
                          className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-blue-600"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteAction(act.id)}
                          aria-label="Action を削除"
                          className="rounded p-1 text-slate-500 hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {act.targets.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {act.targets.map((t) => {
                          const done =
                            (t === "lesson" && act.lesson_registered) ||
                            (t === "risk" && act.risk_registered) ||
                            (t === "checklist" && act.checklist_registered) ||
                            (t === "knowledge" && act.note_reflected);
                          return (
                            <span
                              key={t}
                              className={`inline-flex items-center gap-0.5 rounded border px-1.5 py-0.5 text-[10px] font-semibold ${ACTION_TARGET_BADGE_CLASSES[t]}`}
                            >
                              {ACTION_TARGET_LABELS[t]}
                              {done && (
                                <CheckCircle2
                                  className="h-2.5 w-2.5 text-emerald-700"
                                  aria-label="登録済み"
                                />
                              )}
                            </span>
                          );
                        })}
                      </div>
                    )}

                    {act.description.trim() && (
                      <div className="text-xs text-slate-700">
                        <MarkdownView content={act.description} />
                      </div>
                    )}

                    {act.is_completed && (
                      <div className="pt-1 border-t border-emerald-200/70">
                        <span className="inline-flex items-center gap-0.5 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                          処理済み
                        </span>
                      </div>
                    )}
                  </article>
                ))
              )}
            </div>
          </section>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
