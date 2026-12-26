import type { TaskStatus } from "../types/api";

export const TASK_STATUSES: readonly TaskStatus[] = [
  "new",
  "in_progress",
  "completed",
  "on_hold",
  "deferred",
] as const;

export const OTHER_TASK_STATUSES: readonly TaskStatus[] = [
  "new",
  "completed",
  "on_hold",
  "deferred",
] as const;

export const KANBAN_OTHER_STATUSES: readonly Exclude<TaskStatus, "in_progress">[] = [
  "new",
  "on_hold",
  "deferred",
  "completed",
] as const;

export const KANBAN_ALL_STATUSES: readonly TaskStatus[] = [
  "new",
  "in_progress",
  "on_hold",
  "deferred",
  "completed",
] as const;

export type OtherTaskStatusTab = "all" | Exclude<TaskStatus, "in_progress">;

const STATUS_META: Record<
  TaskStatus,
  { label: string; badgeClass: string; columnAccentClass: string }
> = {
  new: {
    label: "新規",
    badgeClass: "bg-slate-100 text-slate-700 border-slate-200",
    columnAccentClass: "border-t-slate-400",
  },
  in_progress: {
    label: "進行中",
    badgeClass: "bg-blue-100 text-blue-700 border-blue-200",
    columnAccentClass: "border-t-blue-500",
  },
  completed: {
    label: "完了",
    badgeClass: "bg-emerald-100 text-emerald-700 border-emerald-200",
    columnAccentClass: "border-t-emerald-500",
  },
  on_hold: {
    label: "中断",
    badgeClass: "bg-amber-100 text-amber-700 border-amber-200",
    columnAccentClass: "border-t-amber-500",
  },
  deferred: {
    label: "先送り",
    badgeClass: "bg-purple-100 text-purple-700 border-purple-200",
    columnAccentClass: "border-t-purple-500",
  },
};

export function getTaskStatusLabel(status: TaskStatus): string {
  return STATUS_META[status].label;
}

export function getTaskStatusBadgeClass(status: TaskStatus): string {
  return STATUS_META[status].badgeClass;
}

export function getTaskStatusColumnAccentClass(status: TaskStatus): string {
  return STATUS_META[status].columnAccentClass;
}

export function groupTasksByStatus<T extends { status: TaskStatus }>(
  tasks: readonly T[],
): Record<TaskStatus, T[]> {
  const grouped: Record<TaskStatus, T[]> = {
    new: [],
    in_progress: [],
    completed: [],
    on_hold: [],
    deferred: [],
  };
  for (const task of tasks) {
    grouped[task.status].push(task);
  }
  return grouped;
}

export function countTasksByStatus<T extends { status: TaskStatus }>(
  tasks: readonly T[],
): Record<TaskStatus, number> {
  const counts: Record<TaskStatus, number> = {
    new: 0,
    in_progress: 0,
    completed: 0,
    on_hold: 0,
    deferred: 0,
  };
  for (const task of tasks) {
    counts[task.status] += 1;
  }
  return counts;
}

export function filterTasksByStatusTab<T extends { status: TaskStatus }>(
  tasks: readonly T[],
  tab: OtherTaskStatusTab,
): T[] {
  if (tab === "all") {
    return tasks.filter((t) => t.status !== "in_progress");
  }
  return tasks.filter((t) => t.status === tab);
}

export interface KanbanTaskTreeNode<T extends { id: number; parent_id: number | null }> {
  task: T;
  children: KanbanTaskTreeNode<T>[];
  descendantCount: number;
}

/**
 * Builds a recursive parent -> child -> grandchild tree for tasks within the same Kanban column,
 * preserving the input order. Tasks whose parent is not present in the column remain at root level.
 */
export function buildKanbanTaskTree<T extends { id: number; parent_id: number | null }>(
  columnTasks: readonly T[],
): KanbanTaskTreeNode<T>[] {
  const nodeMap = new Map<number, KanbanTaskTreeNode<T>>();
  for (const task of columnTasks) {
    nodeMap.set(task.id, { task, children: [], descendantCount: 0 });
  }

  const wouldCreateCycle = (childId: number, parentId: number): boolean => {
    let cursor: number | null = parentId;
    const seen = new Set<number>([childId]);
    while (cursor !== null) {
      if (seen.has(cursor)) return true;
      seen.add(cursor);
      const parentNode = nodeMap.get(cursor);
      cursor = parentNode ? parentNode.task.parent_id : null;
    }
    return false;
  };

  const roots: KanbanTaskTreeNode<T>[] = [];
  for (const task of columnTasks) {
    const node = nodeMap.get(task.id)!;
    if (
      task.parent_id !== null &&
      nodeMap.has(task.parent_id) &&
      !wouldCreateCycle(task.id, task.parent_id)
    ) {
      nodeMap.get(task.parent_id)!.children.push(node);
    } else {
      roots.push(node);
    }
  }

  const computeDescendantCount = (node: KanbanTaskTreeNode<T>): number => {
    let total = 0;
    for (const child of node.children) {
      total += 1 + computeDescendantCount(child);
    }
    node.descendantCount = total;
    return total;
  };

  for (const root of roots) {
    computeDescendantCount(root);
  }

  return roots;
}

/**
 * Returns true when the Kanban column should span 2 columns in wide layouts.
 */
export function isWideKanbanColumn(status: TaskStatus): boolean {
  return status === "in_progress";
}

/**
 * Returns true when a Kanban task node directly owns 2 or more nested child tasks.
 */
export function hasMultipleKanbanChildren<T extends { id: number; parent_id: number | null }>(
  node: KanbanTaskTreeNode<T>,
): boolean {
  return node.children.length >= 2;
}

/**
 * Returns true when a Kanban task card should span 2 columns inside a wide column
 * (because it or a nested descendant has 2 or more direct children).
 */
export function shouldSpanTwoKanbanColumns<T extends { id: number; parent_id: number | null }>(
  node: KanbanTaskTreeNode<T>,
  isWideColumn: boolean,
): boolean {
  if (!isWideColumn) return false;
  if (hasMultipleKanbanChildren(node)) return true;
  return node.children.some((child) => shouldSpanTwoKanbanColumns(child, true));
}
