import type { ArchiveState } from "../types/api";

export interface ArchiveStateMeta {
  value: ArchiveState;
  label: string;
  description: string;
  badgeClass: string;
}

export const ARCHIVE_STATES: readonly ArchiveState[] = ["active", "archive", "deep_archive"];

export const ARCHIVE_STATE_META: Record<ArchiveState, ArchiveStateMeta> = {
  active: {
    value: "active",
    label: "アクティブ",
    description: "カンバンボード・WBS で管理中のタスク",
    badgeClass: "border-emerald-200 bg-emerald-50 text-emerald-700",
  },
  archive: {
    value: "archive",
    label: "Archive",
    description: "もしかしたら復活させるかもしれないタスクを保管",
    badgeClass: "border-amber-300 bg-amber-50 text-amber-800",
  },
  deep_archive: {
    value: "deep_archive",
    label: "Deep Archive",
    description: "過去データ検索用に保管しておくタスク",
    badgeClass: "border-slate-300 bg-slate-200 text-slate-700",
  },
};

export function getArchiveStateLabel(state: ArchiveState | undefined): string {
  return (state ? ARCHIVE_STATE_META[state] : undefined)?.label ?? ARCHIVE_STATE_META.active.label;
}

export function getArchiveStateBadgeClass(state: ArchiveState | undefined): string {
  return (
    (state ? ARCHIVE_STATE_META[state] : undefined)?.badgeClass ??
    ARCHIVE_STATE_META.active.badgeClass
  );
}
