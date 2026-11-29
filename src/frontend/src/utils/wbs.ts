const MS_PER_DAY = 86_400_000;

export type WbsScale = "day" | "week" | "month";
export type BarDragMode = "move" | "resize-left" | "resize-right";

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
