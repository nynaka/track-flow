const MS_PER_DAY = 86_400_000;

export const MIN_WBS_LABEL_WIDTH = 180;
export const MAX_WBS_LABEL_WIDTH = 560;
export const DEFAULT_WBS_LABEL_WIDTH = 280;

export type WbsScale = "day" | "week" | "month";
export type BarDragMode = "move" | "resize-left" | "resize-right";

export function clampWbsLabelWidth(
  width: number,
  min = MIN_WBS_LABEL_WIDTH,
  max = MAX_WBS_LABEL_WIDTH,
): number {
  return Math.min(max, Math.max(min, Math.round(width)));
}

export function parseIsoDate(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function formatIsoDate(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function diffDays(startIso: string, endIso: string): number {
  return Math.round((parseIsoDate(endIso).getTime() - parseIsoDate(startIso).getTime()) / MS_PER_DAY);
}

export function addDays(iso: string, deltaDays: number): string {
  const dt = parseIsoDate(iso);
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return formatIsoDate(dt);
}

export function applyBarDragDelta(
  startIso: string,
  endIso: string,
  mode: BarDragMode,
  deltaDays: number,
): { start: string; end: string } {
  if (mode === "move") {
    return {
      start: addDays(startIso, deltaDays),
      end: addDays(endIso, deltaDays),
    };
  }
  if (mode === "resize-left") {
    const nextStart = addDays(startIso, deltaDays);
    return {
      start: nextStart > endIso ? endIso : nextStart,
      end: endIso,
    };
  }
  const nextEnd = addDays(endIso, deltaDays);
  return {
    start: startIso,
    end: nextEnd < startIso ? startIso : nextEnd,
  };
}

export interface TimelineRange {
  start: string;
  end: string;
  totalDays: number;
}

export function computeTimelineRange(
  ranges: Array<{ start: string | null; end: string | null }>,
  paddingDays = 5,
): TimelineRange {
  const dates: string[] = [];
  for (const r of ranges) {
    if (r.start) dates.push(r.start);
    if (r.end) dates.push(r.end);
  }
  if (dates.length === 0) {
    const today = formatIsoDate(new Date());
    const start = addDays(today, -7);
    const end = addDays(today, 23);
    return { start, end, totalDays: diffDays(start, end) + 1 };
  }
  dates.sort();
  const start = addDays(dates[0], -paddingDays);
  const rawEnd = addDays(dates[dates.length - 1], paddingDays);
  const minEnd = addDays(start, 20);
  const end = rawEnd < minEnd ? minEnd : rawEnd;
  return {
    start,
    end,
    totalDays: diffDays(start, end) + 1,
  };
}

export function getDayWidthPx(scale: WbsScale): number {
  if (scale === "day") return 32;
  if (scale === "week") return 16;
  return 6;
}

export interface TreeNode<T extends { id: number; parent_id: number | null }> {
  item: T;
  depth: number;
  children: TreeNode<T>[];
}

export function buildTaskTree<T extends { id: number; parent_id: number | null }>(
  items: T[],
): TreeNode<T>[] {
  const byId = new Map<number, T>(items.map((it) => [it.id, it]));
  const childrenMap = new Map<number | null, T[]>();

  for (const item of items) {
    const parentKey =
      item.parent_id !== null && byId.has(item.parent_id) && item.parent_id !== item.id
        ? item.parent_id
        : null;
    const list = childrenMap.get(parentKey) ?? [];
    list.push(item);
    childrenMap.set(parentKey, list);
  }

  const visited = new Set<number>();
  const build = (parentId: number | null, depth: number): TreeNode<T>[] => {
    const list = childrenMap.get(parentId) ?? [];
    const nodes: TreeNode<T>[] = [];
    for (const item of list) {
      if (visited.has(item.id)) continue;
      visited.add(item.id);
      nodes.push({
        item,
        depth,
        children: build(item.id, depth + 1),
      });
    }
    return nodes;
  };

  return build(null, 0);
}

export function reorderList<T>(items: readonly T[], fromIndex: number, toIndex: number): T[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= items.length ||
    toIndex >= items.length ||
    fromIndex === toIndex
  ) {
    return [...items];
  }
  const next = [...items];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

export interface LightningRowInput {
  plannedStart: string | null;
  plannedEnd: string | null;
  progress?: number | null;
}

export type LightningStatus = "behind" | "on_track" | "ahead" | "neutral";

export interface LightningPoint {
  x: number;
  y: number;
  status: LightningStatus;
}

export interface LightningLineData {
  baseX: number;
  points: LightningPoint[];
  polylinePoints: string;
  totalHeight: number;
}

/**
 * Compute WBS lightning line (progress line) coordinates relative to a base date.
 * - Base date line sits at the end of `baseDate` (baseDate + 1 day boundary).
 * - Behind schedule bends left (< baseX); ahead of schedule bends right (> baseX).
 * - Completed past items (progress === 100 && plannedEnd <= baseDate) and unstarted
 *   future items (progress === 0 && plannedStart > baseDate) stay on the base line.
 */
export function computeLightningLine(
  rows: readonly LightningRowInput[],
  timelineStart: string,
  baseDate: string,
  dayWidth: number,
  rowHeight: number,
): LightningLineData {
  const baseX = (diffDays(timelineStart, baseDate) + 1) * dayWidth;
  const totalHeight = rows.length * rowHeight;
  const points: LightningPoint[] = rows.map((row, idx) => {
    const y = idx * rowHeight + rowHeight / 2;
    if (!row.plannedStart || !row.plannedEnd || row.progress === null || row.progress === undefined) {
      return { x: baseX, y, status: "neutral" };
    }
    const clampedProgress = Math.max(0, Math.min(100, row.progress));
    if (clampedProgress === 100 && row.plannedEnd <= baseDate) {
      return { x: baseX, y, status: "on_track" };
    }
    if (clampedProgress === 0 && row.plannedStart > baseDate) {
      return { x: baseX, y, status: "neutral" };
    }
    const barLeft = diffDays(timelineStart, row.plannedStart) * dayWidth;
    const spanDays = Math.max(1, diffDays(row.plannedStart, row.plannedEnd) + 1);
    const barWidth = spanDays * dayWidth;
    const x = barLeft + barWidth * (clampedProgress / 100);
    const delta = x - baseX;
    let status: LightningStatus = "on_track";
    if (delta < -0.5) {
      status = "behind";
    } else if (delta > 0.5) {
      status = "ahead";
    }
    return { x, y, status };
  });

  const coords: string[] = [`${baseX},0`];
  for (const pt of points) {
    coords.push(`${pt.x},${pt.y}`);
  }
  coords.push(`${baseX},${totalHeight}`);

  return {
    baseX,
    points,
    polylinePoints: coords.join(" "),
    totalHeight,
  };
}
