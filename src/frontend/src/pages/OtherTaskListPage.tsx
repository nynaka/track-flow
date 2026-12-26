import {
  Archive,
  ArchiveRestore,
  Calendar,
  ChevronDown,
  ChevronRight,
  Database,
  GripVertical,
  Plus,
  Search,
  Upload,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, ApiError } from "../api/client";
import { ArchiveStateBadge } from "../components/ArchiveStateBadge";
import { MarkdownEditor } from "../components/MarkdownEditor";
import { PrioritySelect } from "../components/PriorityBadge";
import { TaskStatusBadge, TaskStatusSelect } from "../components/TaskStatusBadge";
import { TaskZipImportModal } from "../components/TaskZipImportModal";
import type { ArchiveState, Priority, TaskStatus, TaskSummary } from "../types/api";
import { ARCHIVE_STATE_META, getArchiveStateLabel } from "../utils/archiveState";
import { PRIORITIES, getPriorityCardClass, getPriorityLabel } from "../utils/priority";
import {
  KANBAN_ALL_STATUSES,
  TASK_STATUSES,
  buildKanbanTaskTree,
  getTaskStatusColumnAccentClass,
  getTaskStatusLabel,
  groupTasksByStatus,
  hasMultipleKanbanChildren,
  isWideKanbanColumn,
  shouldSpanTwoKanbanColumns,
  type KanbanTaskTreeNode,
} from "../utils/taskStatus";
import { reorderList } from "../utils/wbs";

export function OtherTaskListPage() {
  const navigate = useNavigate();
  const [tasks, setTasks] = useState<TaskSummary[]>([]);
  const [allTasks, setAllTasks] = useState<TaskSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ message: string; linkTo?: string; linkLabel?: string } | null>(
    null,
  );
  const [q, setQ] = useState("");
  const [updatingId, setUpdatingId] = useState<number | null>(null);
  const [activeContainer, setActiveContainer] = useState<ArchiveState>("active");

  // Drag-and-drop & hierarchy collapse state
  const [draggingTaskId, setDraggingTaskId] = useState<number | null>(null);
  const [dragOverStatus, setDragOverStatus] = useState<TaskStatus | null>(null);
  const [dragOverArchive, setDragOverArchive] = useState<"archive" | "deep_archive" | null>(null);
  const [dragOverTaskId, setDragOverTaskId] = useState<number | null>(null);
  const [collapsedParentIds, setCollapsedParentIds] = useState<Set<number>>(new Set());

  const toggleCollapseParent = (taskId: number) => {
    setCollapsedParentIds((prev) => {
      const next = new Set(prev);
      if (next.has(taskId)) next.delete(taskId);
      else next.add(taskId);
      return next;
    });
  };

  // Create modal
  const [showCreate, setShowCreate] = useState(false);
  const [showZipImport, setShowZipImport] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newParentId, setNewParentId] = useState("");
  const [newStatus, setNewStatus] = useState<TaskStatus>("new");
  const [newPriority, setNewPriority] = useState<Priority>("normal");

  const fetchTasks = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.listTasks({
        q: q || undefined,
        include_archived: true,
      });
      setTasks(data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "タスク一覧の取得に失敗しました。");
    } finally {
      setLoading(false);
    }
  }, [q]);

  useEffect(() => {
    void fetchTasks();
  }, [fetchTasks]);

  const openCreateModal = async (initialStatus: TaskStatus = "new") => {
    setShowCreate(true);
    setNewStatus(initialStatus);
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

  const activeTasks = useMemo(
    () => tasks.filter((t) => (t.archive_state ?? "active") === "active"),
    [tasks],
  );
  const archiveTasks = useMemo(
    () => tasks.filter((t) => t.archive_state === "archive"),
    [tasks],
  );
  const deepArchiveTasks = useMemo(
    () => tasks.filter((t) => t.archive_state === "deep_archive"),
    [tasks],
  );

  const grouped = useMemo(() => groupTasksByStatus(activeTasks), [activeTasks]);

  const handleArchiveStateChange = async (task: TaskSummary, nextState: ArchiveState) => {
    if (task.archive_state === nextState) return;
    const prevTasks = tasks;
    setUpdatingId(task.id);
    setError(null);
    setTasks((prev) =>
      prev.map((item) => (item.id === task.id ? { ...item, archive_state: nextState } : item)),
    );
    try {
      await api.updateTask(task.id, { archive_state: nextState });
      if (nextState === "active") {
        setNotice({
          message: `「${task.title}」をカンバンボード（${getTaskStatusLabel(task.status)}）へ戻しました。`,
        });
      } else {
        setNotice({
          message: `「${task.title}」を ${getArchiveStateLabel(nextState)} へ格納しました（元のステータス「${getTaskStatusLabel(task.status)}」は保持されます）。`,
        });
      }
    } catch (err) {
      setTasks(prevTasks);
      setError(err instanceof ApiError ? err.message : "アーカイブ状態の更新に失敗しました。");
    } finally {
      setUpdatingId(null);
    }
  };

  const handleStatusChange = async (task: TaskSummary, nextStatus: TaskStatus) => {
    if (task.status === nextStatus) return;
    const prevTasks = tasks;
    setUpdatingId(task.id);
    setError(null);

    // Optimistic update (keep card on board in its new status column)
    setTasks((prev) =>
      prev.map((item) => (item.id === task.id ? { ...item, status: nextStatus } : item)),
    );

    try {
      await api.updateTask(task.id, { status: nextStatus });
      if (nextStatus === "in_progress") {
        setNotice({
          message: `「${task.title}」を「進行中」へ移動しました（タスク・WBS 画面にも表示されます）。`,
          linkTo: "/",
          linkLabel: "タスク・WBS を開く",
        });
      } else {
        setNotice({
          message: `「${task.title}」を「${getTaskStatusLabel(nextStatus)}」へ移動しました。`,
        });
      }
    } catch (err) {
      // Rollback on failure
      setTasks(prevTasks);
      setError(err instanceof ApiError ? err.message : "ステータスの更新に失敗しました。");
    } finally {
      setUpdatingId(null);
    }
  };

  const handleDragStart = (e: React.DragEvent<HTMLElement>, taskId: number) => {
    e.stopPropagation();
    setDraggingTaskId(taskId);
    e.dataTransfer.setData("text/plain", String(taskId));
    e.dataTransfer.effectAllowed = "move";
  };

  const handleDragEnd = (e?: React.DragEvent<HTMLElement>) => {
    e?.stopPropagation();
    setDraggingTaskId(null);
    setDragOverStatus(null);
    setDragOverArchive(null);
    setDragOverTaskId(null);
  };

  const reorderSubsetInState = (
    list: TaskSummary[],
    orderedIds: number[],
  ): TaskSummary[] => {
    const targetSet = new Set(orderedIds);
    const byId = new Map(list.map((t) => [t.id, t]));
    let cursor = 0;
    return list.map((t) => {
      if (!targetSet.has(t.id)) return t;
      const replacement = byId.get(orderedIds[cursor]);
      cursor += 1;
      return replacement ?? t;
    });
  };

  const handleReorderGroup = async (orderedIds: number[], optimisticBase?: TaskSummary[]) => {
    const prevTasks = tasks;
    const base = optimisticBase ?? tasks;
    const nextTasks = reorderSubsetInState(base, orderedIds);
    setTasks(nextTasks);
    setError(null);
    try {
      await api.reorderTasks(orderedIds);
    } catch (err) {
      setTasks(prevTasks);
      setError(err instanceof ApiError ? err.message : "タスクの並び替えに失敗しました。");
    }
  };

  const handleCardDragOver = (e: React.DragEvent<HTMLElement>, targetTaskId: number) => {
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = "move";
    if (dragOverTaskId !== targetTaskId) {
      setDragOverTaskId(targetTaskId);
    }
  };

  const handleCardDragLeave = (e: React.DragEvent<HTMLElement>, targetTaskId: number) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null) && dragOverTaskId === targetTaskId) {
      setDragOverTaskId(null);
    }
  };

  const handleBoardCardDrop = async (
    e: React.DragEvent<HTMLElement>,
    targetTask: TaskSummary,
  ) => {
    e.preventDefault();
    e.stopPropagation();
    const rawId = e.dataTransfer.getData("text/plain");
    const draggedId = draggingTaskId ?? (rawId ? Number(rawId) : null);
    setDraggingTaskId(null);
    setDragOverStatus(null);
    setDragOverArchive(null);
    setDragOverTaskId(null);
    if (draggedId === null || Number.isNaN(draggedId) || draggedId === targetTask.id) return;

    const draggedTask = tasks.find((t) => t.id === draggedId);
    if (!draggedTask) return;

    const colTasks = grouped[targetTask.status];
    if (draggedTask.status === targetTask.status) {
      const fromIdx = colTasks.findIndex((t) => t.id === draggedId);
      const toIdx = colTasks.findIndex((t) => t.id === targetTask.id);
      if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return;
      const reordered = reorderList(colTasks, fromIdx, toIdx);
      await handleReorderGroup(reordered.map((t) => t.id));
    } else {
      // Cross-column drop onto a specific card: change status and insert at target position
      const targetIdx = colTasks.findIndex((t) => t.id === targetTask.id);
      const nextColIds = colTasks.map((t) => t.id);
      nextColIds.splice(targetIdx >= 0 ? targetIdx : nextColIds.length, 0, draggedId);
      const prevTasks = tasks;
      const statusUpdated = tasks.map((item) =>
        item.id === draggedId ? { ...item, status: targetTask.status } : item,
      );
      setTasks(reorderSubsetInState(statusUpdated, nextColIds));
      setUpdatingId(draggedId);
      setError(null);
      try {
        await api.updateTask(draggedId, { status: targetTask.status });
        await api.reorderTasks(nextColIds);
      } catch (err) {
        setTasks(prevTasks);
        setError(err instanceof ApiError ? err.message : "タスクの移動・並び替えに失敗しました。");
      } finally {
        setUpdatingId(null);
      }
    }
  };

  const handleContainerCardDrop = async (
    e: React.DragEvent<HTMLElement>,
    containerTasks: TaskSummary[],
    targetTaskId: number,
  ) => {
    e.preventDefault();
    e.stopPropagation();
    const rawId = e.dataTransfer.getData("text/plain");
    const draggedId = draggingTaskId ?? (rawId ? Number(rawId) : null);
    setDraggingTaskId(null);
    setDragOverTaskId(null);
    if (draggedId === null || Number.isNaN(draggedId) || draggedId === targetTaskId) return;

    const fromIdx = containerTasks.findIndex((t) => t.id === draggedId);
    const toIdx = containerTasks.findIndex((t) => t.id === targetTaskId);
    if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return;
    const reordered = reorderList(containerTasks, fromIdx, toIdx);
    await handleReorderGroup(reordered.map((t) => t.id));
  };

  const handleArchiveZoneDragOver = (
    e: React.DragEvent<HTMLElement>,
    target: "archive" | "deep_archive",
  ) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    if (dragOverArchive !== target) {
      setDragOverArchive(target);
    }
  };

  const handleArchiveZoneDragLeave = (
    e: React.DragEvent<HTMLElement>,
    target: "archive" | "deep_archive",
  ) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null) && dragOverArchive === target) {
      setDragOverArchive(null);
    }
  };

  const handleArchiveZoneDrop = (
    e: React.DragEvent<HTMLElement>,
    target: "archive" | "deep_archive",
  ) => {
    e.preventDefault();
    const rawId = e.dataTransfer.getData("text/plain");
    const taskId = draggingTaskId ?? (rawId ? Number(rawId) : null);
    setDraggingTaskId(null);
    setDragOverStatus(null);
    setDragOverArchive(null);
    if (taskId === null || Number.isNaN(taskId)) return;
    const targetTask = tasks.find((t) => t.id === taskId);
    if (!targetTask || targetTask.archive_state === target) return;
    void handleArchiveStateChange(targetTask, target);
  };

  const handleColumnDragOver = (e: React.DragEvent<HTMLElement>, status: TaskStatus) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    if (dragOverStatus !== status) {
      setDragOverStatus(status);
    }
  };

  const handleColumnDragLeave = (e: React.DragEvent<HTMLElement>, status: TaskStatus) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null) && dragOverStatus === status) {
      setDragOverStatus(null);
    }
  };

  const handleColumnDrop = (e: React.DragEvent<HTMLElement>, targetStatus: TaskStatus) => {
    e.preventDefault();
    const rawId = e.dataTransfer.getData("text/plain");
    const taskId = draggingTaskId ?? (rawId ? Number(rawId) : null);
    setDraggingTaskId(null);
    setDragOverStatus(null);
    if (taskId === null || Number.isNaN(taskId)) return;
    const targetTask = tasks.find((t) => t.id === taskId);
    if (!targetTask || targetTask.status === targetStatus) return;
    void handleStatusChange(targetTask, targetStatus);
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
      setNewStatus("new");
      setNewPriority("normal");
      navigate(`/tasks/${created.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "タスク作成に失敗しました。");
    }
  };

  const renderKanbanTaskNode = (
    node: KanbanTaskTreeNode<TaskSummary>,
    depth: number,
    isWideColumn: boolean,
  ) => {
    const t = node.task;
    const isDragging = draggingTaskId === t.id;
    const isCardDropTarget = dragOverTaskId === t.id && draggingTaskId !== t.id;
    const isCollapsed = collapsedParentIds.has(t.id);
    const hasNestedChildren = node.children.length > 0;
    const spanTwoColumns = shouldSpanTwoKanbanColumns(node, isWideColumn);
    const useTwoColChildren = isWideColumn && hasMultipleKanbanChildren(node);

    return (
      <article
        key={t.id}
        data-task-id={t.id}
        data-depth={depth}
        draggable={updatingId !== t.id}
        onDragStart={(e) => handleDragStart(e, t.id)}
        onDragOver={(e) => handleCardDragOver(e, t.id)}
        onDragLeave={(e) => handleCardDragLeave(e, t.id)}
        onDrop={(e) => void handleBoardCardDrop(e, t)}
        onDragEnd={(e) => handleDragEnd(e)}
        className={`group rounded-lg border ${depth > 0 ? "p-2.5 shadow-2xs" : "p-3 shadow-xs"} transition-all hover:shadow-sm cursor-grab active:cursor-grabbing ${getPriorityCardClass(t.priority)} ${
          spanTwoColumns ? "md:col-span-2" : ""
        } ${
          isDragging ? "opacity-50 ring-2 ring-blue-400" : ""
        } ${isCardDropTarget ? "ring-2 ring-blue-500 border-t-4 border-t-blue-500" : ""}`}
      >
        <div className="flex items-start gap-1.5">
          <GripVertical
            className="mt-0.5 h-4 w-4 shrink-0 text-slate-300 group-hover:text-slate-500"
            aria-hidden="true"
          />
          <div className="min-w-0 flex-1 space-y-1.5">
            <Link
              to={`/tasks/${t.id}`}
              className="block text-sm font-semibold text-slate-900 hover:text-blue-700 hover:underline break-words"
            >
              {t.title}
            </Link>

            {depth === 0 && t.parent_id !== null && t.parent_title && (
              <div className="flex flex-wrap items-center gap-1 text-xs text-slate-500">
                <span>親:</span>
                <Link
                  to={`/tasks/${t.parent_id}`}
                  className="truncate max-w-[140px] hover:text-blue-600 hover:underline"
                >
                  {t.parent_title}
                </Link>
                {t.parent_status && <TaskStatusBadge status={t.parent_status} />}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span className="rounded bg-slate-100 px-1.5 py-0.5">
                作業項目 {t.work_item_count}
              </span>
              {t.planned_start_date && t.planned_end_date && (
                <span className="inline-flex items-center gap-1">
                  <Calendar className="h-3 w-3" aria-hidden="true" />
                  {t.planned_start_date}〜{t.planned_end_date}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-1.5 border-t border-slate-200/70 pt-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <TaskStatusSelect
              value={t.status}
              disabled={updatingId === t.id}
              ariaLabel={`${t.title} のステータス`}
              onChange={(nextStatus) => void handleStatusChange(t, nextStatus)}
            />
            <PrioritySelect
              value={t.priority}
              disabled={updatingId === t.id}
              ariaLabel={`${t.title} の優先度`}
              onChange={(nextPriority) => void handlePriorityChange(t, nextPriority)}
            />
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={updatingId === t.id}
              onClick={() => void handleArchiveStateChange(t, "archive")}
              aria-label={`${t.title} を Archive へ格納`}
              title="Archive へ格納（復活候補）"
              className="inline-flex items-center gap-1 rounded border border-amber-200 bg-amber-50/80 px-1.5 py-0.5 text-[11px] font-medium text-amber-800 hover:bg-amber-100 disabled:opacity-50"
            >
              <Archive className="h-3 w-3" aria-hidden="true" />
              Archive
            </button>
            <button
              type="button"
              disabled={updatingId === t.id}
              onClick={() => void handleArchiveStateChange(t, "deep_archive")}
              aria-label={`${t.title} を Deep Archive へ格納`}
              title="Deep Archive へ格納（検索用保管）"
              className="inline-flex items-center gap-1 rounded border border-slate-300 bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-200 disabled:opacity-50"
            >
              <Database className="h-3 w-3" aria-hidden="true" />
              Deep
            </button>
          </div>
        </div>

        {t.status === "in_progress" && (
          <div className="mt-1.5 text-right">
            <Link to="/" className="text-xs font-medium text-blue-600 hover:underline">
              WBS 表示 →
            </Link>
          </div>
        )}

        {hasNestedChildren && (
          <div
            data-children-of={t.id}
            className="mt-2.5 space-y-2 rounded-lg border border-slate-200/90 bg-slate-50/80 p-2"
          >
            <button
              type="button"
              onClick={() => toggleCollapseParent(t.id)}
              aria-expanded={!isCollapsed}
              aria-label={
                isCollapsed ? `${t.title} の子タスクを展開` : `${t.title} の子タスクを折りたたむ`
              }
              className="flex w-full items-center gap-1 text-[11px] font-semibold text-slate-600 hover:text-slate-900"
            >
              {isCollapsed ? (
                <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              )}
              <span>子タスク ({node.descendantCount})</span>
            </button>
            {!isCollapsed && (
              <div
                data-children-layout={useTwoColChildren ? "two-column" : "single-column"}
                className={
                  useTwoColChildren
                    ? "grid grid-cols-1 gap-2 border-l-2 border-blue-200 pl-2 md:grid-cols-2 items-start"
                    : "space-y-2 border-l-2 border-blue-200 pl-2"
                }
              >
                {node.children.map((childNode) =>
                  renderKanbanTaskNode(childNode, depth + 1, isWideColumn),
                )}
              </div>
            )}
          </div>
        )}
      </article>
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">全タスク（カンバンボード）</h1>
          <p className="text-sm text-slate-500">
            進行中を含む全ステータスのタスクをドラッグ＆ドロップまたはセレクトで管理します。「進行中」のタスクはタスク・WBS 画面でも表示されます。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowZipImport(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 shadow-xs hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
            ZIP インポート
          </button>
          <button
            type="button"
            onClick={() => void openCreateModal("new")}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white shadow-xs hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            新規タスク作成
          </button>
        </div>
      </div>

      {/* Container Tabs & Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <div
          role="tablist"
          aria-label="タスク格納先切替"
          className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-slate-100 p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeContainer === "active"}
            onClick={() => setActiveContainer("active")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
              activeContainer === "active"
                ? "bg-white text-blue-700 shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <span>カンバンボード</span>
            <span className="rounded-full bg-slate-200/80 px-1.5 py-0.5 text-xs font-semibold text-slate-700">
              {activeTasks.length}
            </span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeContainer === "archive"}
            onClick={() => setActiveContainer("archive")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
              activeContainer === "archive"
                ? "bg-white text-amber-800 shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Archive className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Archive</span>
            <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-xs font-semibold text-amber-800">
              {archiveTasks.length}
            </span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeContainer === "deep_archive"}
            onClick={() => setActiveContainer("deep_archive")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
              activeContainer === "deep_archive"
                ? "bg-white text-slate-900 shadow-xs"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            <Database className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Deep Archive</span>
            <span className="rounded-full bg-slate-200 px-1.5 py-0.5 text-xs font-semibold text-slate-700">
              {deepArchiveTasks.length}
            </span>
          </button>
        </div>

        <div className="flex flex-1 min-w-[220px] items-center gap-2">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="text"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="タスク名・概要を検索..."
              aria-label="タスク名・概要を検索"
              className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-1.5 text-sm focus:border-blue-500 focus:outline-none"
            />
          </div>
          {q && (
            <button
              type="button"
              onClick={() => setQ("")}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
            >
              クリア
            </button>
          )}
        </div>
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
      ) : activeContainer === "active" ? (
        <div className="space-y-4">
        <div
          className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6"
          aria-label="ステータス別カンバンボード"
        >
          {KANBAN_ALL_STATUSES.map((colStatus) => {
            const colTasks = grouped[colStatus];
            const isDropTarget = dragOverStatus === colStatus;
            const isWideColumn = isWideKanbanColumn(colStatus);
            return (
              <section
                key={colStatus}
                data-column-span={isWideColumn ? "2" : "1"}
                aria-label={`${getTaskStatusLabel(colStatus)} カラム`}
                onDragOver={(e) => handleColumnDragOver(e, colStatus)}
                onDragLeave={(e) => handleColumnDragLeave(e, colStatus)}
                onDrop={(e) => handleColumnDrop(e, colStatus)}
                className={`flex min-h-[340px] flex-col rounded-xl border border-t-4 border-slate-200 bg-slate-100/70 transition-colors ${getTaskStatusColumnAccentClass(colStatus)} ${
                  isWideColumn ? "md:col-span-2" : ""
                } ${
                  isDropTarget ? "ring-2 ring-blue-400 bg-blue-50/50" : ""
                }`}
              >
                {/* Column Header */}
                <header className="flex items-center justify-between gap-2 border-b border-slate-200/80 bg-white/80 px-3.5 py-2.5 rounded-t-lg">
                  <div className="flex items-center gap-2">
                    <TaskStatusBadge status={colStatus} />
                    <span className="rounded-full bg-slate-200/80 px-2 py-0.5 text-xs font-semibold text-slate-700">
                      {colTasks.length}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void openCreateModal(colStatus)}
                    aria-label={`${getTaskStatusLabel(colStatus)}にタスクを追加`}
                    title={`${getTaskStatusLabel(colStatus)}にタスクを追加`}
                    className="rounded-md p-1 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                  </button>
                </header>

                {/* Cards Container */}
                <div className="flex-1 p-2.5">
                  {colTasks.length === 0 ? (
                    <div className="flex h-24 items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white/40 px-3 text-center text-xs text-slate-400">
                      ここにドロップまたは「+」で追加
                    </div>
                  ) : (
                    <div
                      data-column-cards={colStatus}
                      className={
                        isWideColumn
                          ? "grid grid-cols-1 gap-2.5 md:grid-cols-2 items-start"
                          : "space-y-2.5"
                      }
                    >
                      {buildKanbanTaskTree(colTasks).map((node) =>
                        renderKanbanTaskNode(node, 0, isWideColumn),
                      )}
                    </div>
                  )}
                </div>
              </section>
            );
          })}
        </div>

        {/* Drag-and-drop Archive Containers */}
        <section
          aria-label="アーカイブ格納エリア"
          className="grid grid-cols-1 gap-4 md:grid-cols-2"
        >
          <div
            onDragOver={(e) => handleArchiveZoneDragOver(e, "archive")}
            onDragLeave={(e) => handleArchiveZoneDragLeave(e, "archive")}
            onDrop={(e) => handleArchiveZoneDrop(e, "archive")}
            className={`flex items-center justify-between gap-3 rounded-xl border-2 border-dashed p-4 transition-colors ${
              dragOverArchive === "archive"
                ? "border-amber-500 bg-amber-50 ring-2 ring-amber-300"
                : "border-amber-200 bg-amber-50/40"
            }`}
          >
            <div className="flex items-start gap-3">
              <Archive className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" aria-hidden="true" />
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-bold text-amber-900">Archive</h2>
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">
                    {archiveTasks.length} 件
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-amber-800/80">
                  {ARCHIVE_STATE_META.archive.description}（ここにカードをドロップして格納）
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setActiveContainer("archive")}
              className="shrink-0 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-medium text-amber-900 hover:bg-amber-50"
            >
              一覧を見る
            </button>
          </div>

          <div
            onDragOver={(e) => handleArchiveZoneDragOver(e, "deep_archive")}
            onDragLeave={(e) => handleArchiveZoneDragLeave(e, "deep_archive")}
            onDrop={(e) => handleArchiveZoneDrop(e, "deep_archive")}
            className={`flex items-center justify-between gap-3 rounded-xl border-2 border-dashed p-4 transition-colors ${
              dragOverArchive === "deep_archive"
                ? "border-slate-500 bg-slate-200/70 ring-2 ring-slate-400"
                : "border-slate-300 bg-slate-100/70"
            }`}
          >
            <div className="flex items-start gap-3">
              <Database className="mt-0.5 h-5 w-5 shrink-0 text-slate-600" aria-hidden="true" />
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-bold text-slate-900">Deep Archive</h2>
                  <span className="rounded-full bg-slate-200 px-2 py-0.5 text-xs font-semibold text-slate-700">
                    {deepArchiveTasks.length} 件
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-slate-600">
                  {ARCHIVE_STATE_META.deep_archive.description}（ここにカードをドロップして格納）
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setActiveContainer("deep_archive")}
              className="shrink-0 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              一覧を見る
            </button>
          </div>
        </section>
        </div>
      ) : (
        <section
          aria-label={`${getArchiveStateLabel(activeContainer)} 一覧`}
          className="space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <ArchiveStateBadge state={activeContainer} />
                <span className="text-sm font-bold text-slate-900">
                  {activeContainer === "archive" ? archiveTasks.length : deepArchiveTasks.length} 件
                </span>
              </div>
              <p className="text-xs text-slate-500">
                {ARCHIVE_STATE_META[activeContainer].description}
                （タスクのステータスは保持されたまま保管されます）
              </p>
            </div>
            {activeContainer === "deep_archive" && (
              <Link
                to="/search"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Search className="h-3.5 w-3.5" aria-hidden="true" />
                テキスト検索画面へ
              </Link>
            )}
          </div>

          {(activeContainer === "archive" ? archiveTasks : deepArchiveTasks).length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-400">
              {getArchiveStateLabel(activeContainer)} に格納されているタスクはありません。
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
              {(activeContainer === "archive" ? archiveTasks : deepArchiveTasks).map((t) => {
                const containerList =
                  activeContainer === "archive" ? archiveTasks : deepArchiveTasks;
                const isDragging = draggingTaskId === t.id;
                const isCardDropTarget = dragOverTaskId === t.id && draggingTaskId !== t.id;
                return (
                <article
                  key={t.id}
                  draggable={updatingId !== t.id}
                  onDragStart={(e) => handleDragStart(e, t.id)}
                  onDragOver={(e) => handleCardDragOver(e, t.id)}
                  onDragLeave={(e) => handleCardDragLeave(e, t.id)}
                  onDrop={(e) => void handleContainerCardDrop(e, containerList, t.id)}
                  onDragEnd={handleDragEnd}
                  className={`group rounded-xl border p-4 shadow-xs space-y-3 cursor-grab active:cursor-grabbing transition-all ${getPriorityCardClass(t.priority)} ${
                    isDragging ? "opacity-50 ring-2 ring-blue-400" : ""
                  } ${isCardDropTarget ? "ring-2 ring-blue-500" : ""}`}
                >
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <TaskStatusBadge status={t.status} />
                        <ArchiveStateBadge state={t.archive_state} />
                      </div>
                      <GripVertical
                        className="h-4 w-4 text-slate-300 group-hover:text-slate-500"
                        aria-hidden="true"
                      />
                    </div>
                    <Link
                      to={`/tasks/${t.id}`}
                      className="block text-sm font-bold text-slate-900 hover:text-blue-700 hover:underline break-words"
                    >
                      #{t.id} {t.title}
                    </Link>
                    {t.description && (
                      <p className="line-clamp-2 text-xs text-slate-600">{t.description}</p>
                    )}
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="rounded bg-slate-100 px-1.5 py-0.5">
                        作業項目 {t.work_item_count}
                      </span>
                      {t.parent_id !== null && t.parent_title && (
                        <span>
                          親:{" "}
                          <Link
                            to={`/tasks/${t.parent_id}`}
                            className="hover:text-blue-600 hover:underline"
                          >
                            {t.parent_title}
                          </Link>
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/70 pt-2.5">
                    <button
                      type="button"
                      disabled={updatingId === t.id}
                      onClick={() => void handleArchiveStateChange(t, "active")}
                      className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-700 hover:bg-blue-100 disabled:opacity-50"
                    >
                      <ArchiveRestore className="h-3.5 w-3.5" aria-hidden="true" />
                      カンバンに戻す
                    </button>
                    {activeContainer === "archive" ? (
                      <button
                        type="button"
                        disabled={updatingId === t.id}
                        onClick={() => void handleArchiveStateChange(t, "deep_archive")}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                      >
                        <Database className="h-3.5 w-3.5" aria-hidden="true" />
                        Deep Archive へ
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={updatingId === t.id}
                        onClick={() => void handleArchiveStateChange(t, "archive")}
                        className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800 hover:bg-amber-100 disabled:opacity-50"
                      >
                        <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                        Archive へ
                      </button>
                    )}
                  </div>
                </article>
                );
              })}
            </div>
          )}
        </section>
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
                placeholder="例: 次期フェーズ調査"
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

      <TaskZipImportModal
        open={showZipImport}
        parentTasks={activeTasks}
        onClose={() => setShowZipImport(false)}
        onImported={() => {
          void fetchTasks();
        }}
      />
    </div>
  );
}
