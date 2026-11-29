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
