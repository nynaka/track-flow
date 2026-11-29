import type { Priority } from "../types/api";

export const PRIORITIES: readonly Priority[] = ["highest", "high", "normal", "low"] as const;

const PRIORITY_META: Record<
  Priority,
  {
    label: string;
    badgeClass: string;
    cardClass: string;
    surfaceClass: string;
  }
> = {
  highest: {
    label: "最優先",
    badgeClass: "bg-rose-100 text-rose-700 border-rose-200",
    cardClass: "bg-rose-50/80 border-rose-200 hover:border-rose-300",
    surfaceClass: "bg-rose-50/75",
  },
  high: {
    label: "高優先",
    badgeClass: "bg-amber-100 text-amber-800 border-amber-200",
    cardClass: "bg-amber-50/80 border-amber-200 hover:border-amber-300",
    surfaceClass: "bg-amber-50/75",
  },
  normal: {
    label: "普通",
    badgeClass: "bg-sky-100 text-sky-700 border-sky-200",
    cardClass: "bg-sky-50/60 border-sky-200 hover:border-sky-300",
    surfaceClass: "bg-sky-50/55",
  },
  low: {
    label: "低優先",
    badgeClass: "bg-slate-100 text-slate-600 border-slate-200",
    cardClass: "bg-slate-50 border-slate-200 hover:border-slate-300",
    surfaceClass: "bg-slate-100/60",
  },
};

export function getPriorityLabel(priority: Priority): string {
  return PRIORITY_META[priority].label;
}

export function getPriorityBadgeClass(priority: Priority): string {
  return PRIORITY_META[priority].badgeClass;
}

export function getPriorityCardClass(priority: Priority): string {
  return PRIORITY_META[priority].cardClass;
}

export function getPrioritySurfaceClass(priority: Priority): string {
  return PRIORITY_META[priority].surfaceClass;
}
