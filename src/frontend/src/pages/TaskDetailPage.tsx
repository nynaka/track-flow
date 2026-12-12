import {
  ArrowLeft,
  BookOpenCheck,
  Download,
  ExternalLink,
  Link2,
  Paperclip,
  Plus,
  Trash2,
  Upload,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api, ApiError } from "../api/client";
import { ArchiveStateSelect } from "../components/ArchiveStateBadge";
import { CommentTagBadges, CommentTagSelector } from "../components/CommentTagSelector";
import { FilePickerField } from "../components/FilePickerModal";
import { MarkdownEditor } from "../components/MarkdownEditor";
import { MarkdownView } from "../components/MarkdownView";
import { PrioritySelect } from "../components/PriorityBadge";
import { TaskStatusBadge, TaskStatusSelect } from "../components/TaskStatusBadge";
import { WbsGantt, type WbsRowItem } from "../components/WbsGantt";
import { WorkItemModal } from "../components/WorkItemModal";
import type {
  ArchiveState,
  CommentTag,
  FileFolder,
  Priority,
  Retrospective,
  StoredFile,
  TaskDetail,
  TaskStatus,
  TaskSummary,
  WorkItemDetail,
} from "../types/api";
import { formatJstDateTime, parseUtcTimestamp } from "../utils/datetime";
import { PRIORITIES, getPriorityLabel } from "../utils/priority";
import { TASK_STATUSES, getTaskStatusLabel } from "../utils/taskStatus";
import { reorderList, type WbsScale } from "../utils/wbs";
import { subscribeWorkItemUpdated } from "../utils/workItemPopout";

export function TaskDetailPage() {
  const { taskId } = useParams<{ taskId: string }>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const numericId = Number(taskId);

  const [task, setTask] = useState<TaskDetail | null>(null);
  const [allTasks, setAllTasks] = useState<TaskSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [scale, setScale] = useState<WbsScale>("day");

  // Edit task info
  const [editingTask, setEditingTask] = useState(false);
  const [editTitle, setEditTitle] = useState("");
  const [editDesc, setEditDesc] = useState("");
  const [editParentId, setEditParentId] = useState<string>("");
  const [editStatus, setEditStatus] = useState<TaskStatus>("new");
  const [editPriority, setEditPriority] = useState<Priority>("normal");
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [updatingPriority, setUpdatingPriority] = useState(false);
  const [updatingArchive, setUpdatingArchive] = useState(false);

  // Add work item form
  const [showAddItem, setShowAddItem] = useState(false);
  const [itemTitle, setItemTitle] = useState("");
  const [itemPriority, setItemPriority] = useState<Priority>("normal");
  const [itemPStart, setItemPStart] = useState("");
  const [itemPEnd, setItemPEnd] = useState("");

  // Add child task modal
  const [showAddChildTask, setShowAddChildTask] = useState(false);
  const [childTitle, setChildTitle] = useState("");
  const [childDesc, setChildDesc] = useState("");
  const [childStatus, setChildStatus] = useState<TaskStatus>("new");
  const [childPriority, setChildPriority] = useState<Priority>("normal");
  const [creatingChildTask, setCreatingChildTask] = useState(false);
  const [childTaskError, setChildTaskError] = useState<string | null>(null);

  // Selected work item modal
  const [selectedItemId, setSelectedItemId] = useState<number | null>(null);

  // Task comments
  const [newComment, setNewComment] = useState("");
  const [newCommentTags, setNewCommentTags] = useState<CommentTag[]>([]);
  const [editingCommentId, setEditingCommentId] = useState<number | null>(null);
  const [editingCommentBody, setEditingCommentBody] = useState("");
  const [editingCommentTags, setEditingCommentTags] = useState<CommentTag[]>([]);

  // Task attachments
  const [notice, setNotice] = useState<string | null>(null);
  const [noticeLink, setNoticeLink] = useState<{ to: string; label: string } | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileInputKey, setFileInputKey] = useState(0);
  const [uploadDesc, setUploadDesc] = useState("");
  const [uploading, setUploading] = useState(false);
  const [existingFiles, setExistingFiles] = useState<StoredFile[]>([]);
  const [fileFolders, setFileFolders] = useState<FileFolder[]>([]);
  const [loadingFilePicker, setLoadingFilePicker] = useState(false);
  const [linkFileId, setLinkFileId] = useState<string>("");
  const [linkDesc, setLinkDesc] = useState("");
  const [editingAttId, setEditingAttId] = useState<number | null>(null);
  const [editingAttDesc, setEditingAttDesc] = useState("");

  // Task retrospective (1 per task, KPTA)
  const [taskRetro, setTaskRetro] = useState<Retrospective | null>(null);

  const loadData = useCallback(async () => {
    setError(null);
    try {
      const [detail, list, files] = await Promise.all([
        api.getTask(numericId),
        api.listTasks(),
        api.listFiles(),
      ]);
      setTask(detail);
      setAllTasks(list);
      setExistingFiles(files);
      setEditTitle(detail.title);
      setEditDesc(detail.description);
      setEditParentId(detail.parent_id ? String(detail.parent_id) : "");
      setEditStatus(detail.status);
      setEditPriority(detail.priority);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "タスクの取得に失敗しました。");
    } finally {
      setLoading(false);
    }
  }, [numericId]);

  useEffect(() => {
    setShowAddChildTask(false);
    setShowAddItem(false);
    setNotice(null);
    setNoticeLink(null);
    void loadData();
  }, [loadData]);

  const refreshFilePickerData = useCallback(async () => {
    setLoadingFilePicker(true);
    try {
      const [files, folders] = await Promise.all([
        api.listFiles(),
        api.listFileFolders().catch(() => [] as FileFolder[]),
      ]);
      setExistingFiles(files);
      setFileFolders(folders);
    } catch {
      // Keep previously loaded list if refresh fails
    } finally {
      setLoadingFilePicker(false);
    }
  }, []);

  const loadRetrospectives = useCallback(async () => {
    if (!Number.isFinite(numericId)) return;
    try {
      const retros = await api.listRetrospectives({ task_id: numericId });
      setTaskRetro(retros[0] ?? null);
    } catch {
      // Optional section; keep task detail usable even if ledger fetch fails
    }
  }, [numericId]);

  useEffect(() => {
    void loadRetrospectives();
  }, [loadRetrospectives]);

  const queryWorkItemId = searchParams.get("workItemId");
  useEffect(() => {
    if (!queryWorkItemId || !task) return;
    const parsed = Number(queryWorkItemId);
    if (Number.isInteger(parsed) && task.work_items.some((wi) => wi.id === parsed)) {
      setSelectedItemId(parsed);
    }
  }, [queryWorkItemId, task]);

  // Sync changes saved in a work item popout window
  useEffect(() => {
    return subscribeWorkItemUpdated(({ taskId: updatedTaskId }) => {
      if (updatedTaskId === numericId) {
        void loadData();
      }
    });
  }, [numericId, loadData]);

  // Compute forbidden parent IDs (self + all descendants) to prevent cycles in UI
  const forbiddenParentIds = useMemo(() => {
    const blocked = new Set<number>([numericId]);
    let added = true;
    while (added) {
      added = false;
      for (const t of allTasks) {
        if (t.parent_id !== null && blocked.has(t.parent_id) && !blocked.has(t.id)) {
          blocked.add(t.id);
          added = true;
        }
      }
    }
    return blocked;
  }, [allTasks, numericId]);

  const childTasks = useMemo(
    () => allTasks.filter((t) => t.parent_id === numericId),
    [allTasks, numericId],
  );

  const selectedWorkItem: WorkItemDetail | null = useMemo(() => {
    if (!task || selectedItemId === null) return null;
    return task.work_items.find((w) => w.id === selectedItemId) ?? null;
  }, [task, selectedItemId]);

  const wbsRows: WbsRowItem[] = useMemo(() => {
    if (!task) return [];
    const workItemRows: WbsRowItem[] = task.work_items.map((wi) => ({
      id: wi.id,
      rowKey: `work-item:${wi.id}`,
      label: wi.title,
      sublabel:
        wi.planned_start_date && wi.planned_end_date
          ? `${wi.planned_start_date} 〜 ${wi.planned_end_date}`
          : "予定未設定",
      priority: wi.priority,
      attachmentCount: wi.attachment_count,
      commentCount: wi.comment_count,
      plannedStart: wi.planned_start_date,
      plannedEnd: wi.planned_end_date,
      actualStart: wi.actual_start_date,
      actualEnd: wi.actual_end_date,
      progress: wi.progress ?? 0,
      interactive: true,
      reorderable: true,
      deletable: true,
    }));

    const childTaskRows: WbsRowItem[] = childTasks.map((child) => ({
      id: child.id,
      rowKey: `child-task:${child.id}`,
      label: child.title,
      badgeLabel: "子タスク",
      status: child.status,
      sublabel:
        child.planned_start_date && child.planned_end_date
          ? `${child.planned_start_date} 〜 ${child.planned_end_date} · 作業項目 ${child.work_item_count} 件`
          : `予定未設定 · 作業項目 ${child.work_item_count} 件`,
      priority: child.priority,
      plannedStart: child.planned_start_date,
      plannedEnd: child.planned_end_date,
      actualStart: child.actual_start_date,
      actualEnd: child.actual_end_date,
      progress: child.progress ?? null,
      interactive: false,
      reorderable: false,
      deletable: false,
    }));

    return [...workItemRows, ...childTaskRows];
  }, [task, childTasks]);

  const handleScheduleCommit = async (itemId: number, plannedStart: string, plannedEnd: string) => {
    if (!task) return;
    const prev = task;
    // Optimistic update
    setTask({
      ...task,
      work_items: task.work_items.map((w) =>
        w.id === itemId
          ? { ...w, planned_start_date: plannedStart, planned_end_date: plannedEnd }
          : w,
      ),
    });
    try {
      await api.updateWorkItemSchedule(itemId, {
        planned_start_date: plannedStart,
        planned_end_date: plannedEnd,
      });
    } catch (err) {
      // Rollback on failure
      setTask(prev);
      setError(err instanceof ApiError ? err.message : "WBS 期間の更新に失敗しました。");
    }
  };

  const handleQuickStatusChange = async (nextStatus: TaskStatus) => {
    if (!task || task.status === nextStatus) return;
    setUpdatingStatus(true);
    setError(null);
    try {
      const updated = await api.updateTask(numericId, { status: nextStatus });
      setTask(updated);
      setEditStatus(updated.status);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "ステータスの更新に失敗しました。");
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleQuickPriorityChange = async (nextPriority: Priority) => {
    if (!task || task.priority === nextPriority) return;
    setUpdatingPriority(true);
    setError(null);
    try {
      const updated = await api.updateTask(numericId, { priority: nextPriority });
      setTask(updated);
      setEditPriority(updated.priority);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "優先度の更新に失敗しました。");
    } finally {
      setUpdatingPriority(false);
    }
  };

  const handleSaveTask = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await api.updateTask(numericId, {
        title: editTitle.trim(),
        description: editDesc,
        parent_id: editParentId ? Number(editParentId) : null,
        status: editStatus,
        priority: editPriority,
      });
      setEditingTask(false);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "タスク更新に失敗しました。");
    }
  };

  const handleDeleteTask = async () => {
    if (!window.confirm("このタスクを削除しますか？（子タスクは単独タスクに昇格されます）")) return;
    await api.deleteTask(numericId);
    navigate("/");
  };

  const openAddChildTaskModal = () => {
    setChildTitle("");
    setChildDesc("");
    setChildStatus("new");
    setChildPriority("normal");
    setChildTaskError(null);
    setShowAddChildTask(true);
  };

  const handleCreateChildTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!childTitle.trim() || creatingChildTask) return;
    setError(null);
    setChildTaskError(null);
    setNotice(null);
    setNoticeLink(null);
    setCreatingChildTask(true);
    try {
      const created = await api.createTask({
        title: childTitle.trim(),
        description: childDesc,
        parent_id: numericId,
        status: childStatus,
        priority: childPriority,
      });
      setShowAddChildTask(false);
      setChildTitle("");
      setChildDesc("");
      setChildStatus("new");
      setChildPriority("normal");
      setNotice(`子タスク「${created.title}」を作成しました。`);
      setNoticeLink({ to: `/tasks/${created.id}`, label: "作成した子タスクを開く" });
      await loadData();
    } catch (err) {
      setChildTaskError(err instanceof ApiError ? err.message : "子タスクの追加に失敗しました。");
    } finally {
      setCreatingChildTask(false);
    }
  };

  const handleAddWorkItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!itemTitle.trim()) return;
    setError(null);
    try {
      await api.createWorkItem(numericId, {
        title: itemTitle.trim(),
        priority: itemPriority,
        planned_start_date: itemPStart || null,
        planned_end_date: itemPEnd || null,
      });
      setItemTitle("");
      setItemPriority("normal");
      setItemPStart("");
      setItemPEnd("");
      setShowAddItem(false);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "作業項目の追加に失敗しました。");
    }
  };

  const handleWorkItemReorder = async (fromIndex: number, toIndex: number) => {
    if (
      !task ||
      fromIndex === toIndex ||
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= task.work_items.length ||
      toIndex >= task.work_items.length
    ) {
      return;
    }
    const prev = task;
    const nextItems = reorderList(task.work_items, fromIndex, toIndex).map((item, idx) => ({
      ...item,
      sort_order: idx,
    }));
    setTask({ ...task, work_items: nextItems });
    setError(null);
    try {
      const updated = await api.reorderWorkItems(
        numericId,
        nextItems.map((item) => item.id),
      );
      setTask((current) => (current ? { ...current, work_items: updated } : current));
    } catch (err) {
      setTask(prev);
      setError(err instanceof ApiError ? err.message : "作業項目の並び替えに失敗しました。");
    }
  };

  const handleDeleteWorkItem = async (itemId: number, itemLabel: string) => {
    if (!window.confirm(`作業項目「${itemLabel}」を削除しますか？`)) return;
    setError(null);
    try {
      await api.deleteWorkItem(itemId);
      if (selectedItemId === itemId) setSelectedItemId(null);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "作業項目の削除に失敗しました。");
    }
  };

  const handleUploadTaskAttachment = async () => {
    if (!selectedFile) return;
    setError(null);
    setNotice(null);
    setNoticeLink(null);
    setUploading(true);
    try {
      const att = await api.uploadTaskAttachment(numericId, selectedFile, uploadDesc);
      setSelectedFile(null);
      setFileInputKey((k) => k + 1);
      setUploadDesc("");
      setNotice(
        att.deduplicated
          ? "既存の同一物理ファイルを再利用してタスクにリンクしました（重複保存なし）。"
          : "タスクにファイルをアップロードしました。",
      );
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "アップロードに失敗しました。");
    } finally {
      setUploading(false);
    }
  };

  const handleLinkExistingFileToTask = async () => {
    if (!linkFileId) return;
    setError(null);
    setNotice(null);
    setNoticeLink(null);
    try {
      await api.linkExistingFileToTask(numericId, {
        file_id: Number(linkFileId),
        description: linkDesc,
      });
      setLinkFileId("");
      setLinkDesc("");
      setNotice("既存ファイルをタスクにリンクしました。");
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "既存ファイルのリンクに失敗しました。");
    }
  };

  if (loading) {
    return <div className="p-8 text-center text-sm text-slate-400">読み込み中...</div>;
  }

  if (!task) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-sm text-red-700">
        {error ?? "タスクが見つかりません。"}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Breadcrumb & Header */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
          <Link
            to={task.status === "in_progress" ? "/" : "/other-tasks"}
            className="inline-flex items-center gap-1 hover:text-blue-600"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {task.status === "in_progress" ? "タスク・WBS" : "カンバンボード"}
          </Link>
          {task.ancestors.map((anc) => (
            <span key={anc.id} className="inline-flex items-center gap-2">
              <span>/</span>
              <Link to={`/tasks/${anc.id}`} className="hover:text-blue-600">
                {anc.title}
              </Link>
              <TaskStatusBadge status={anc.status} />
            </span>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-bold text-slate-900">{task.title}</h1>
            <TaskStatusSelect
              value={task.status}
              disabled={updatingStatus}
              size="md"
              ariaLabel="タスクのステータス"
              onChange={(nextStatus) => void handleQuickStatusChange(nextStatus)}
            />
            <PrioritySelect
              value={task.priority}
              disabled={updatingPriority}
              size="md"
              ariaLabel="タスクの優先度"
              onChange={(nextPriority) => void handleQuickPriorityChange(nextPriority)}
            />
            <ArchiveStateSelect
              value={task.archive_state ?? "active"}
              disabled={updatingArchive}
              ariaLabel="タスクのアーカイブ格納先"
              onChange={async (nextArchive: ArchiveState) => {
                if (task.archive_state === nextArchive) return;
                setUpdatingArchive(true);
                setError(null);
                try {
                  const updated = await api.updateTask(numericId, { archive_state: nextArchive });
                  setTask(updated);
                } catch (err) {
                  setError(
                    err instanceof ApiError ? err.message : "アーカイブ状態の更新に失敗しました。",
                  );
                } finally {
                  setUpdatingArchive(false);
                }
              }}
            />
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setEditingTask((v) => !v)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              {editingTask ? "編集を閉じる" : "タスク編集"}
            </button>
            <button
              type="button"
              onClick={handleDeleteTask}
              className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-sm font-medium text-red-600 hover:bg-red-50"
            >
              <Trash2 className="h-4 w-4" />
              削除
            </button>
            <a
              href={api.getTaskExportUrl(task.id)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              エクスポート
            </a>
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}
      {notice && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700"
        >
          <span>{notice}</span>
          {noticeLink && (
            <Link
              to={noticeLink.to}
              className="font-semibold text-emerald-800 underline hover:text-emerald-950"
            >
              {noticeLink.label}
            </Link>
          )}
        </div>
      )}

      {/* Task Description / Edit Panel */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        {editingTask ? (
          <form onSubmit={handleSaveTask} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">タスク名</label>
              <input
                type="text"
                required
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">ステータス</label>
                <select
                  value={editStatus}
                  onChange={(e) => setEditStatus(e.target.value as TaskStatus)}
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
                  value={editPriority}
                  onChange={(e) => setEditPriority(e.target.value as Priority)}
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
                <label className="block text-xs font-semibold text-slate-700 mb-1">親タスク設定</label>
                <select
                  value={editParentId}
                  onChange={(e) => setEditParentId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="">なし（単独タスク）</option>
                  {allTasks
                    .filter((t) => !forbiddenParentIds.has(t.id))
                    .map((t) => (
                      <option key={t.id} value={t.id}>
                        [{getTaskStatusLabel(t.status)}] #{t.id} {t.title}
                      </option>
                    ))}
                </select>
              </div>
            </div>
            <MarkdownEditor label="タスク概要（Markdown）" value={editDesc} onChange={setEditDesc} />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingTask(false)}
                className="rounded-lg border border-slate-300 px-4 py-1.5 text-sm"
              >
                キャンセル
              </button>
              <button
                type="submit"
                className="rounded-lg bg-blue-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-blue-700"
              >
                保存
              </button>
            </div>
          </form>
        ) : (
          <div className="space-y-2">
            <h2 className="text-sm font-bold text-slate-700">タスク概要</h2>
            <MarkdownView content={task.description} />
          </div>
        )}
      </section>

      {/* WBS Section */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold text-slate-900">WBS（予算・実績管理）</h2>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowAddItem((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              作業項目を追加
            </button>
            <button
              type="button"
              onClick={openAddChildTaskModal}
              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-white px-3 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              子タスクを追加
            </button>
          </div>
        </div>

        {showAddItem && (
          <form
            onSubmit={handleAddWorkItem}
            className="flex flex-wrap items-end gap-3 rounded-xl border border-blue-200 bg-blue-50/40 p-4"
          >
            <div className="flex-1 min-w-[200px]">
              <label className="block text-xs font-semibold text-slate-700 mb-1">作業項目名 *</label>
              <input
                type="text"
                required
                value={itemTitle}
                onChange={(e) => setItemTitle(e.target.value)}
                placeholder="例: DBスキーマ設計"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">優先度</label>
              <select
                value={itemPriority}
                onChange={(e) => setItemPriority(e.target.value as Priority)}
                aria-label="新規作業項目の優先度"
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
              >
                {PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {getPriorityLabel(p)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">予定開始日</label>
              <input
                type="date"
                value={itemPStart}
                onChange={(e) => setItemPStart(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">予定終了日</label>
              <input
                type="date"
                value={itemPEnd}
                onChange={(e) => setItemPEnd(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
              />
            </div>
            <button
              type="submit"
              className="rounded-lg bg-blue-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-blue-700"
            >
              追加
            </button>
          </form>
        )}

        <WbsGantt
          rows={wbsRows}
          scale={scale}
          onScaleChange={setScale}
          interactive
          onScheduleCommit={handleScheduleCommit}
          onRowClick={(id, row) => {
            if (row.rowKey?.startsWith("child-task:")) {
              navigate(`/tasks/${id}`);
            } else {
              setSelectedItemId(id);
            }
          }}
          onRowReorder={handleWorkItemReorder}
          onRowDelete={handleDeleteWorkItem}
        />
      </section>

      {/* Task Attachments Section */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
        <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
          <Paperclip className="h-4 w-4 text-slate-500" />
          タスク添付ファイル ({task.attachments.length})
        </h2>

        <div className="grid grid-cols-1 gap-4 rounded-xl bg-slate-50 p-4 md:grid-cols-2">
          <div className="space-y-2">
            <div className="text-xs font-semibold text-slate-700">新規アップロード</div>
            <input
              key={fileInputKey}
              type="file"
              onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
              className="block w-full text-xs text-slate-600 file:mr-2 file:rounded-md file:border-0 file:bg-blue-50 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-blue-700 hover:file:bg-blue-100"
            />
            <MarkdownEditor
              label="説明（Markdown 対応）"
              placeholder="ファイルの簡単な説明（Markdown 形式で数行記述できます）"
              value={uploadDesc}
              onChange={setUploadDesc}
              rows={3}
            />
            <button
              type="button"
              disabled={!selectedFile || uploading}
              onClick={() => void handleUploadTaskAttachment()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-900 disabled:opacity-40"
            >
              <Upload className="h-3.5 w-3.5" />
              {uploading ? "アップロード中..." : "アップロード"}
            </button>
          </div>

          <div className="space-y-2">
            <div className="text-xs font-semibold text-slate-700">
              アップロード済みファイルを再利用リンク
            </div>
            <FilePickerField
              files={existingFiles}
              folders={fileFolders}
              selectedFileId={linkFileId}
              onChange={setLinkFileId}
              onOpenPicker={() => void refreshFilePickerData()}
              loading={loadingFilePicker}
              ariaLabel="既存ファイル選択"
            />
            <MarkdownEditor
              label="説明（Markdown 対応）"
              placeholder="このタスクでの説明（Markdown 形式で数行記述できます）"
              value={linkDesc}
              onChange={setLinkDesc}
              rows={3}
            />
            <button
              type="button"
              disabled={!linkFileId}
              onClick={() => void handleLinkExistingFileToTask()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40"
            >
              <Link2 className="h-3.5 w-3.5" />
              既存ファイルをリンク
            </button>
          </div>
        </div>

        {task.attachments.length === 0 ? (
          <p className="text-xs text-slate-400">タスクに添付されたファイルはありません。</p>
        ) : (
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
            {[...task.attachments]
              .sort(
                (a, b) =>
                  parseUtcTimestamp(b.created_at).getTime() -
                    parseUtcTimestamp(a.created_at).getTime() || b.id - a.id,
              )
              .map((att) => (
              <li key={att.id} className="space-y-2 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0 flex-1 flex flex-wrap items-baseline gap-2">
                    <span className="text-sm font-medium text-slate-900 truncate">
                      {att.display_filename}
                    </span>
                    <span className="text-xs text-slate-400">
                      {(att.file_size / 1024).toFixed(1)} KB
                    </span>
                    <span className="text-xs text-slate-400">
                      アップロード: {formatJstDateTime(att.created_at)}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingAttId(att.id);
                        setEditingAttDesc(att.description);
                      }}
                      className="rounded-md px-2 py-1 text-xs text-slate-600 hover:bg-slate-100"
                    >
                      説明編集
                    </button>
                    <a
                      href={api.getFileDownloadUrl(att.file_id, att.display_filename)}
                      className="inline-flex items-center gap-1 rounded-md bg-blue-50 px-2 py-1 text-xs font-medium text-blue-700 hover:bg-blue-100"
                    >
                      <Download className="h-3.5 w-3.5" />
                      DL
                    </a>
                    <button
                      type="button"
                      onClick={async () => {
                        setError(null);
                        try {
                          await api.unlinkTaskAttachment(att.id);
                          setNoticeLink(null);
                          setNotice("タスクからの添付リンクを解除しました。");
                          await loadData();
                        } catch (err) {
                          setError(
                            err instanceof ApiError
                              ? err.message
                              : "添付リンクの解除に失敗しました。",
                          );
                        }
                      }}
                      aria-label="添付リンク解除"
                      className="rounded-md p-1 text-red-600 hover:bg-red-50"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {editingAttId === att.id ? (
                  <div className="space-y-2">
                    <MarkdownEditor
                      label="説明（Markdown 対応）"
                      value={editingAttDesc}
                      onChange={setEditingAttDesc}
                      rows={3}
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingAttId(null)}
                        className="rounded-lg border border-slate-300 px-3 py-1 text-xs text-slate-600 hover:bg-slate-50"
                      >
                        キャンセル
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          setError(null);
                          try {
                            await api.updateTaskAttachment(att.id, { description: editingAttDesc });
                            setEditingAttId(null);
                            await loadData();
                          } catch (err) {
                            setError(
                              err instanceof ApiError ? err.message : "説明の更新に失敗しました。",
                            );
                          }
                        }}
                        className="rounded-lg bg-blue-600 px-3 py-1 text-xs font-medium text-white hover:bg-blue-700"
                      >
                        保存
                      </button>
                    </div>
                  </div>
                ) : att.description.trim() ? (
                  <div className="rounded-lg bg-slate-50/70 px-3 py-2">
                    <MarkdownView content={att.description} />
                  </div>
                ) : (
                  <div className="text-xs text-slate-400">説明なし</div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Task Comments Section */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
        <h2 className="text-base font-bold text-slate-900">
          タスクコメント ({task.comments.length})
        </h2>

        <div className="space-y-3">
          {[...task.comments]
            .sort(
              (a, b) =>
                parseUtcTimestamp(b.created_at).getTime() -
                  parseUtcTimestamp(a.created_at).getTime() || b.id - a.id,
            )
            .map((c) => (
            <div key={c.id} className="rounded-xl border border-slate-200 p-4">
              {editingCommentId === c.id ? (
                <div className="space-y-2">
                  <CommentTagSelector
                    selected={editingCommentTags}
                    onChange={setEditingCommentTags}
                    compact
                  />
                  <MarkdownEditor value={editingCommentBody} onChange={setEditingCommentBody} rows={4} />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingCommentId(null)}
                      className="rounded-lg border border-slate-300 px-3 py-1 text-xs"
                    >
                      キャンセル
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await api.updateTaskComment(c.id, editingCommentBody, editingCommentTags);
                        setEditingCommentId(null);
                        await loadData();
                      }}
                      className="rounded-lg bg-blue-600 px-3 py-1 text-xs text-white"
                    >
                      更新
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  {c.tags && c.tags.length > 0 && (
                    <div className="mb-2">
                      <CommentTagBadges tags={c.tags} />
                    </div>
                  )}
                  <MarkdownView content={c.body} />
                  <div className="mt-2 flex items-center justify-between text-xs text-slate-400">
                    <span>更新: {formatJstDateTime(c.updated_at)}</span>
                    <div className="flex gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingCommentId(c.id);
                          setEditingCommentBody(c.body);
                          setEditingCommentTags(c.tags ?? []);
                        }}
                        className="text-slate-600 hover:text-blue-600"
                      >
                        編集
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await api.deleteTaskComment(c.id);
                          await loadData();
                        }}
                        className="text-red-600 hover:underline"
                      >
                        削除
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          ))}
        </div>

        <div className="space-y-2 border-t border-slate-100 pt-4">
          <CommentTagSelector selected={newCommentTags} onChange={setNewCommentTags} />
          <MarkdownEditor
            label="コメントを追加"
            value={newComment}
            onChange={setNewComment}
            rows={4}
          />
          <div className="flex justify-end">
            <button
              type="button"
              disabled={!newComment.trim()}
              onClick={async () => {
                await api.createTaskComment(numericId, newComment, newCommentTags);
                setNewComment("");
                setNewCommentTags([]);
                await loadData();
              }}
              className="rounded-lg bg-slate-800 px-4 py-2 text-sm font-medium text-white hover:bg-slate-900 disabled:opacity-40"
            >
              コメント投稿
            </button>
          </div>
        </div>
      </section>

      {/* Task KPTA Retrospective Section (1 per task) */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <BookOpenCheck className="h-4 w-4 text-blue-600" aria-hidden="true" />
            <h2 className="text-base font-bold text-slate-900">振り返り（KPTA）</h2>
            <span className="text-xs text-slate-500">
              本タスク・配下作業項目・子孫タスクのタグ付きコメントを集約して KPTA 振り返りを行います
            </span>
          </div>
          <Link
            to={`/ledgers?tab=retrospectives&taskId=${task.id}`}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700"
          >
            KPTA 振り返りボードを開く
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>

        {taskRetro ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2.5 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                KPTA
              </span>
              <span className="font-medium text-slate-900">{taskRetro.title}</span>
              {taskRetro.retrospective_date && (
                <span className="text-xs text-slate-500">({taskRetro.retrospective_date})</span>
              )}
              <span className="rounded-full bg-slate-200/80 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                Action {taskRetro.actions_count} 件
              </span>
            </div>
            <Link
              to={`/ledgers?tab=retrospectives&taskId=${task.id}`}
              className="text-xs text-blue-600 hover:underline"
            >
              ボードで編集する
            </Link>
          </div>
        ) : (
          <p className="text-xs text-slate-400">
            このタスクの振り返りはまだ作成されていません。「KPTA 振り返りボードを開く」から開始できます。
          </p>
        )}
      </section>

      {showAddChildTask && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="子タスクを追加"
        >
          <form
            onSubmit={handleCreateChildTask}
            className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white p-6 shadow-xl space-y-4"
          >
            <div className="space-y-1">
              <h2 className="text-lg font-bold text-slate-900">子タスクを追加</h2>
              <p className="text-xs text-slate-500">
                親タスク: #{task.id} {task.title}
              </p>
            </div>
            {childTaskError && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
              >
                {childTaskError}
              </div>
            )}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">タスク名 *</label>
              <input
                type="text"
                required
                value={childTitle}
                onChange={(e) => setChildTitle(e.target.value)}
                placeholder="例: サブ機能の設計・実装"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
              />
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">ステータス</label>
                <select
                  aria-label="子タスクのステータス"
                  value={childStatus}
                  onChange={(e) => setChildStatus(e.target.value as TaskStatus)}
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
                  aria-label="子タスクの優先度"
                  value={childPriority}
                  onChange={(e) => setChildPriority(e.target.value as Priority)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  {PRIORITIES.map((p) => (
                    <option key={p} value={p}>
                      {getPriorityLabel(p)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <MarkdownEditor
              label="タスク概要（Markdown）"
              value={childDesc}
              onChange={setChildDesc}
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={creatingChildTask}
                onClick={() => setShowAddChildTask(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                キャンセル
              </button>
              <button
                type="submit"
                disabled={creatingChildTask || !childTitle.trim()}
                className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {creatingChildTask ? "作成中..." : "作成"}
              </button>
            </div>
          </form>
        </div>
      )}

      {selectedWorkItem && (
        <WorkItemModal
          item={selectedWorkItem}
          onClose={() => setSelectedItemId(null)}
          onUpdated={loadData}
        />
      )}
    </div>
  );
}
