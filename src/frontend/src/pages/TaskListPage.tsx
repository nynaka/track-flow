import { ChevronDown, ChevronRight, Pencil, Plus, Search, StickyNote, Upload } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, ApiError } from "../api/client";
import { MarkdownEditor } from "../components/MarkdownEditor";
import { MarkdownView } from "../components/MarkdownView";
import { PrioritySelect } from "../components/PriorityBadge";
import { TaskStatusBadge, TaskStatusSelect } from "../components/TaskStatusBadge";
import { TaskZipImportModal } from "../components/TaskZipImportModal";
import { WbsBannerDialog } from "../components/WbsBannerDialog";
import { WbsGantt, type WbsRowItem } from "../components/WbsGantt";
import type { Priority, TaskStatus, TaskSummary, WbsBanner } from "../types/api";
import { formatJstDateTime } from "../utils/datetime";
import { PRIORITIES, getPriorityLabel } from "../utils/priority";
import { TASK_STATUSES, getTaskStatusLabel } from "../utils/taskStatus";
import { buildTaskTree, reorderList, type TreeNode, type WbsScale } from "../utils/wbs";

export function TaskListPage() {
  const navigate = useNavigate();
  const [tasks, setTasks] = useState<TaskSummary[]>([]);
  const [allTasks, setAllTasks] = useState<TaskSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ message: string; linkTo?: string; linkLabel?: string } | null>(
    null,
  );
  const [q, setQ] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [scale, setScale] = useState<WbsScale>("day");
  const [collapsed, setCollapsed] = useState<Set<number>>(new Set());
  const [updatingId, setUpdatingId] = useState<number | null>(null);

  // WBS memo banner state
  const [banner, setBanner] = useState<WbsBanner>({ content: "", updated_at: null });
  const [bannerCollapsed, setBannerCollapsed] = useState(false);
  const [showBannerDialog, setShowBannerDialog] = useState(false);

  // Create modal
  const [showCreate, setShowCreate] = useState(false);
  const [showZipImport, setShowZipImport] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newParentId, setNewParentId] = useState<string>("");
  const [newStatus, setNewStatus] = useState<TaskStatus>("in_progress");
  const [newPriority, setNewPriority] = useState<Priority>("normal");

  const fetchTasks = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.listTasks({
        q: q || undefined,
        date_from: dateFrom || undefined,
        date_to: dateTo || undefined,
        status: ["in_progress"],
      });
      setTasks(data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "タスク一覧の取得に失敗しました。");
    } finally {
      setLoading(false);
    }
  }, [q, dateFrom, dateTo]);

  useEffect(() => {
    void fetchTasks();
  }, [fetchTasks]);

  useEffect(() => {
    let active = true;
    api
      .getWbsBanner()
      .then((data) => {
        if (active) setBanner(data);
      })
      .catch(() => {
        // Optional memo banner; ignore fetch failures so task list remains usable
      });
    return () => {
      active = false;
    };
  }, []);

  const openCreateModal = async () => {
    setShowCreate(true);
    setNewStatus("in_progress");
    setNewPriority("normal");
    try {
      const all = await api.listTasks();
      setAllTasks(all);
    } catch {
      setAllTasks(tasks);
    }
  };

  const handlePriorityChange = async (task: TaskSummary, nextPriority: Priority) => {
    if (task.priority === nextPriority) return;
    const prevTasks = tasks;
    setUpdatingId(task.id);
    setError(null);
    setTasks((prev) =>
      prev.map((item) => (item.id === task.id ? { ...item, priority: nextPriority } : item)),
    );
    try {
      await api.updateTask(task.id, { priority: nextPriority });
    } catch (err) {
      setTasks(prevTasks);
      setError(err instanceof ApiError ? err.message : "優先度の更新に失敗しました。");
    } finally {
      setUpdatingId(null);
    }
  };

  const handleStatusChange = async (task: TaskSummary, nextStatus: TaskStatus) => {
    if (task.status === nextStatus) return;
    setUpdatingId(task.id);
    setError(null);
    try {
      await api.updateTask(task.id, { status: nextStatus });
      if (nextStatus !== "in_progress") {
        setTasks((prev) => prev.filter((item) => item.id !== task.id));
        setNotice({
          message: `「${task.title}」を「${getTaskStatusLabel(nextStatus)}」に変更しました（カンバンボードで確認できます）。`,
          linkTo: "/other-tasks",
          linkLabel: "カンバンボードを開く",
        });
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "ステータスの更新に失敗しました。");
    } finally {
      setUpdatingId(null);
    }
  };

  const tree = useMemo(() => buildTaskTree(tasks), [tasks]);

  const flatVisible = useMemo(() => {
    const out: Array<{ node: TreeNode<TaskSummary>; hasChildren: boolean }> = [];
    const walk = (nodes: TreeNode<TaskSummary>[]) => {
      for (const n of nodes) {
        const hasChildren = n.children.length > 0;
        out.push({ node: n, hasChildren });
        if (hasChildren && !collapsed.has(n.item.id)) {
          walk(n.children);
        }
      }
    };
    walk(tree);
    return out;
  }, [tree, collapsed]);

  const wbsRows: WbsRowItem[] = useMemo(
    () =>
      flatVisible.map(({ node }) => ({
        id: node.item.id,
        label: `${"　".repeat(node.depth)}${node.depth > 0 ? "└ " : ""}${node.item.title}`,
        sublabel: `作業項目 ${node.item.work_item_count} 件`,
        priority: node.item.priority,
        plannedStart: node.item.planned_start_date,
        plannedEnd: node.item.planned_end_date,
        actualStart: node.item.actual_start_date,
        actualEnd: node.item.actual_end_date,
        progress: node.item.progress ?? null,
      })),
    [flatVisible],
  );

  const toggleCollapse = (id: number) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleTaskRowReorder = async (fromIndex: number, toIndex: number) => {
    if (fromIndex === toIndex) return;
    const prevTasks = tasks;
    const reorderedVisible = reorderList(flatVisible, fromIndex, toIndex);
    const orderedIds = reorderedVisible.map(({ node }) => node.item.id);
    const targetSet = new Set(orderedIds);
    const byId = new Map(tasks.map((t) => [t.id, t]));
    let cursor = 0;
    const nextTasks = tasks.map((t) => {
      if (!targetSet.has(t.id)) return t;
      const replacement = byId.get(orderedIds[cursor]);
      cursor += 1;
      return replacement ?? t;
    });

    setTasks(nextTasks);
    setError(null);
    try {
      await api.reorderTasks(orderedIds);
    } catch (err) {
      setTasks(prevTasks);
      setError(err instanceof ApiError ? err.message : "タスクの並び替えに失敗しました。");
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    setError(null);
    try {
      const created = await api.createTask({
        title: newTitle.trim(),
        description: newDesc,
        parent_id: newParentId ? Number(newParentId) : null,
        status: newStatus,
        priority: newPriority,
      });
      setShowCreate(false);
      setNewTitle("");
      setNewDesc("");
      setNewParentId("");
      setNewStatus("in_progress");
      setNewPriority("normal");
      navigate(`/tasks/${created.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "タスク作成に失敗しました。");
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">タスク一覧・WBS</h1>
          <p className="text-sm text-slate-500">
            進行中ステータスのタスク階層ツリーと配下作業項目の集約 WBS（予算・実績）を表示します。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!banner.content.trim() && (
            <button
              type="button"
              onClick={() => setShowBannerDialog(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50/70 px-3.5 py-2 text-sm font-medium text-amber-900 shadow-xs hover:bg-amber-100/80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
            >
              <StickyNote className="h-4 w-4" aria-hidden="true" />
              メモバナーを追加
            </button>
          )}
          <button
            type="button"
            onClick={async () => {
              setShowZipImport(true);
              try {
                setAllTasks(await api.listTasks());
              } catch {
                setAllTasks(tasks);
              }
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 shadow-xs hover:bg-slate-50"
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
            ZIP インポート
          </button>
          <button
            type="button"
            onClick={() => void openCreateModal()}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white shadow-xs hover:bg-blue-700"
          >
            <Plus className="h-4 w-4" />
            新規タスク作成
          </button>
        </div>
      </div>

      {/* Memo Banner */}
      {banner.content.trim() && (
        <section
          role="region"
          aria-label="メモバナー"
          className="rounded-xl border border-amber-200 bg-amber-50/60 shadow-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setBannerCollapsed((v) => !v)}
                aria-expanded={!bannerCollapsed}
                aria-label={bannerCollapsed ? "メモバナーを展開" : "メモバナーを折りたたむ"}
                className="rounded p-0.5 text-amber-800 hover:bg-amber-100 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
              >
                {bannerCollapsed ? (
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
              <StickyNote className="h-4 w-4 text-amber-600" aria-hidden="true" />
              <span className="text-xs font-bold text-amber-900">メモ・備忘録</span>
              {banner.updated_at && (
                <span className="text-[11px] text-amber-800/70">
                  更新: {formatJstDateTime(banner.updated_at)}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setShowBannerDialog(true)}
              className="inline-flex items-center gap-1 rounded-md border border-amber-300/80 bg-white px-2.5 py-1 text-xs font-medium text-amber-900 hover:bg-amber-100/70 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600"
            >
              <Pencil className="h-3 w-3" aria-hidden="true" />
              編集
            </button>
          </div>
          {!bannerCollapsed && (
            <div className="border-t border-amber-200/70 bg-white/75 px-4 py-3 rounded-b-xl">
              <MarkdownView content={banner.content} />
            </div>
          )}
        </section>
      )}

      {/* Filter Bar */}
      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="flex-1 min-w-[200px]">
          <label className="block text-xs font-semibold text-slate-600 mb-1">キーワード検索</label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="タスク名・概要を検索..."
              className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-1.5 text-sm focus:border-blue-500 focus:outline-none"
            />
          </div>
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">期間開始</label>
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">期間終了</label>
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
          />
        </div>
        {(q || dateFrom || dateTo) && (
          <button
            type="button"
            onClick={() => {
              setQ("");
              setDateFrom("");
              setDateTo("");
            }}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
          >
            クリア
          </button>
        )}
      </div>

      {notice && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-800"
        >
          <span>{notice.message}</span>
          <div className="flex items-center gap-3">
            {notice.linkTo && notice.linkLabel && (
              <Link to={notice.linkTo} className="font-semibold underline hover:text-blue-900">
                {notice.linkLabel}
              </Link>
            )}
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="text-xs text-blue-600 hover:text-blue-900"
            >
              閉じる
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-400">
          読み込み中...
        </div>
      ) : tasks.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-12 text-center">
          <p className="text-sm text-slate-500 mb-3">
            進行中ステータスのタスクはありません。新規作成するか、
            <Link to="/other-tasks" className="font-semibold text-blue-600 hover:underline">
              カンバンボード
            </Link>
            から進行中へ変更してください。
          </p>
          <button
            type="button"
            onClick={() => void openCreateModal()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
          >
            <Plus className="h-4 w-4" />
            進行中タスクを作成
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Task Tree Table */}
          <div className="rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden">
            <div className="border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-semibold text-slate-600">
              タスク階層ツリー ({tasks.length} 件)
            </div>
            <ul className="divide-y divide-slate-100">
              {flatVisible.map(({ node, hasChildren }) => {
                const t = node.item;
                const isCollapsed = collapsed.has(t.id);
                return (
                  <li
                    key={t.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 hover:bg-slate-50"
                  >
                    <div
                      className="flex items-center gap-2 min-w-0 flex-1"
                      style={{ paddingLeft: `${node.depth * 20}px` }}
                    >
                      {hasChildren ? (
                        <button
                          type="button"
                          onClick={() => toggleCollapse(t.id)}
                          aria-label={isCollapsed ? "展開" : "折りたたみ"}
                          className="rounded p-0.5 text-slate-500 hover:bg-slate-200"
                        >
                          {isCollapsed ? (
                            <ChevronRight className="h-4 w-4" />
                          ) : (
                            <ChevronDown className="h-4 w-4" />
                          )}
                        </button>
                      ) : (
                        <span className="w-5" />
                      )}
                      <button
                        type="button"
                        onClick={() => navigate(`/tasks/${t.id}`)}
                        className="truncate text-left text-sm font-semibold text-blue-700 hover:underline"
                      >
                        {t.title}
                      </button>
                      {node.depth === 0 && t.parent_id !== null && t.parent_title && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">
                          <span>親:</span>
                          <Link
                            to={`/tasks/${t.parent_id}`}
                            className="hover:text-blue-600 hover:underline"
                          >
                            {t.parent_title}
                          </Link>
                          {t.parent_status && <TaskStatusBadge status={t.parent_status} />}
                        </span>
                      )}
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">
                        作業項目 {t.work_item_count}
                      </span>
                    </div>
                    <div className="flex items-center gap-3 text-xs text-slate-500">
                      <PrioritySelect
                        value={t.priority}
                        disabled={updatingId === t.id}
                        ariaLabel={`${t.title} の優先度`}
                        onChange={(nextPriority) => void handlePriorityChange(t, nextPriority)}
                      />
                      <TaskStatusSelect
                        value={t.status}
                        disabled={updatingId === t.id}
                        ariaLabel={`${t.title} のステータス`}
                        onChange={(nextStatus) => void handleStatusChange(t, nextStatus)}
                      />
                      <span>
                        予定:{" "}
                        {t.planned_start_date && t.planned_end_date
                          ? `${t.planned_start_date} 〜 ${t.planned_end_date}`
                          : "未設定"}
                      </span>
                      <span>
                        実績:{" "}
                        {t.actual_start_date && t.actual_end_date
                          ? `${t.actual_start_date} 〜 ${t.actual_end_date}`
                          : "未設定"}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>

          {/* Synchronized WBS */}
          <WbsGantt
            rows={wbsRows}
            scale={scale}
            onScaleChange={setScale}
            onRowClick={(id) => navigate(`/tasks/${id}`)}
            onRowReorder={handleTaskRowReorder}
          />
        </div>
      )}

      {/* Create Task Modal */}
      {showCreate && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="新規タスク作成"
        >
          <form
            onSubmit={handleCreate}
            className="w-full max-w-2xl rounded-2xl bg-white p-6 shadow-xl space-y-4"
          >
            <h2 className="text-lg font-bold text-slate-900">新規タスク作成</h2>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">タスク名 *</label>
              <input
                type="text"
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="例: Phase 1 リリース準備"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
              />
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">ステータス</label>
                <select
                  value={newStatus}
                  onChange={(e) => setNewStatus(e.target.value as TaskStatus)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  {TASK_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {getTaskStatusLabel(s)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">優先度</label>
                <select
                  value={newPriority}
                  onChange={(e) => setNewPriority(e.target.value as Priority)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  {PRIORITIES.map((p) => (
                    <option key={p} value={p}>
                      {getPriorityLabel(p)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  親タスク（任意）
                </label>
                <select
                  value={newParentId}
                  onChange={(e) => setNewParentId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="">なし（単独タスク）</option>
                  {allTasks.map((t) => (
                    <option key={t.id} value={t.id}>
                      [{getTaskStatusLabel(t.status)}] #{t.id} {t.title}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <MarkdownEditor label="タスク概要（Markdown）" value={newDesc} onChange={setNewDesc} />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                キャンセル
              </button>
              <button
                type="submit"
                className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
              >
                作成
              </button>
            </div>
          </form>
        </div>
      )}

      {showBannerDialog && (
        <WbsBannerDialog
          title={banner.content.trim() ? "メモバナーを編集" : "メモバナーを追加"}
          initialContent={banner.content}
          onSave={async (nextContent) => {
            const updated = await api.updateWbsBanner(nextContent);
            setBanner(updated);
            setBannerCollapsed(false);
          }}
          onClose={() => setShowBannerDialog(false)}
        />
      )}

      <TaskZipImportModal
        open={showZipImport}
        parentTasks={allTasks}
        onClose={() => setShowZipImport(false)}
        onImported={() => {
          void fetchTasks();
        }}
      />
    </div>
  );
}
