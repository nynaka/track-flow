import { describe, expect, it } from "vitest";
import {
  DEFAULT_WBS_LABEL_WIDTH,
  MAX_WBS_LABEL_WIDTH,
  MIN_WBS_LABEL_WIDTH,
  addDays,
  applyBarDragDelta,
  buildTaskTree,
  clampWbsLabelWidth,
  computeLightningLine,
  computeTimelineRange,
  diffDays,
  reorderList,
} from "../../src/frontend/src/utils/wbs";

describe("WBS utilities", () => {
  it("computes date differences and shifts accurately", () => {
    expect(diffDays("2026-05-01", "2026-05-10")).toBe(9);
    expect(addDays("2026-05-01", 9)).toBe("2026-05-10");
    expect(addDays("2026-05-10", -9)).toBe("2026-05-01");
  });

  it("applies drag move and resize while keeping start <= end", () => {
    expect(applyBarDragDelta("2026-05-05", "2026-05-10", "move", 3)).toEqual({
      start: "2026-05-08",
      end: "2026-05-13",
    });

    // Resize left beyond end clamps to end
    expect(applyBarDragDelta("2026-05-05", "2026-05-10", "resize-left", 10)).toEqual({
      start: "2026-05-10",
      end: "2026-05-10",
    });

    // Resize right before start clamps to start
    expect(applyBarDragDelta("2026-05-05", "2026-05-10", "resize-right", -10)).toEqual({
      start: "2026-05-05",
      end: "2026-05-05",
    });
  });

  it("computes timeline range with padding", () => {
    const range = computeTimelineRange([
      { start: "2026-05-10", end: "2026-05-20" },
      { start: "2026-05-05", end: "2026-05-15" },
    ]);
    expect(range.start <= "2026-05-05").toBe(true);
    expect(range.end >= "2026-05-20").toBe(true);
    expect(range.totalDays).toBeGreaterThanOrEqual(16);
  });

  it("builds nested task tree from flat summaries", () => {
    const tree = buildTaskTree([
      { id: 1, parent_id: null, title: "Root" },
      { id: 2, parent_id: 1, title: "Child" },
      { id: 3, parent_id: 2, title: "Grandchild" },
      { id: 4, parent_id: 999, title: "Orphan becomes root" },
    ]);
    expect(tree).toHaveLength(2);
    expect(tree[0].item.id).toBe(1);
    expect(tree[0].children[0].item.id).toBe(2);
    expect(tree[0].children[0].children[0].item.id).toBe(3);
    expect(tree[1].item.id).toBe(4);
  });

  it("reorders list items immutably for WBS drag-and-drop", () => {
    const items = ["a", "b", "c", "d"];
    expect(reorderList(items, 0, 2)).toEqual(["b", "c", "a", "d"]);
    expect(reorderList(items, 3, 1)).toEqual(["a", "d", "b", "c"]);
    expect(reorderList(items, 1, 1)).toEqual(["a", "b", "c", "d"]);
    expect(reorderList(items, -1, 2)).toEqual(["a", "b", "c", "d"]);
    expect(reorderList(items, 0, 10)).toEqual(["a", "b", "c", "d"]);
    expect(items).toEqual(["a", "b", "c", "d"]);
  });

  it("computes WBS lightning line points for behind, on-track, ahead, future, and completed rows", () => {
    // Timeline starts at 2026-05-01, dayWidth = 10px, rowHeight = 56px
    // Base date = 2026-05-05 -> end of day 5 -> baseX = (4 + 1) * 10 = 50
    const result = computeLightningLine(
      [
        // 1. 2026-05-01..2026-05-10 (10 days, 0..100px), progress 50% -> x=50 (on_track)
        { plannedStart: "2026-05-01", plannedEnd: "2026-05-10", progress: 50 },
        // 2. 2026-05-01..2026-05-10, progress 20% -> x=20 < 50 (behind)
        { plannedStart: "2026-05-01", plannedEnd: "2026-05-10", progress: 20 },
        // 3. 2026-05-01..2026-05-10, progress 80% -> x=80 > 50 (ahead)
        { plannedStart: "2026-05-01", plannedEnd: "2026-05-10", progress: 80 },
        // 4. Past completed (2026-05-01..2026-05-03, 100%) -> stays on baseX=50 (on_track)
        { plannedStart: "2026-05-01", plannedEnd: "2026-05-03", progress: 100 },
        // 5. Future not started (2026-05-08..2026-05-12, 0%) -> stays on baseX=50 (neutral)
        { plannedStart: "2026-05-08", plannedEnd: "2026-05-12", progress: 0 },
        // 6. Future started early (2026-05-08..2026-05-12, 50%) -> x=70 + 25 = 95 (ahead)
        { plannedStart: "2026-05-08", plannedEnd: "2026-05-12", progress: 50 },
        // 7. Unscheduled -> stays on baseX=50 (neutral)
        { plannedStart: null, plannedEnd: null, progress: null },
      ],
      "2026-05-01",
      "2026-05-05",
      10,
      56,
    );

    expect(result.baseX).toBe(50);
    expect(result.totalHeight).toBe(7 * 56);
    expect(result.points.map((p) => [p.x, p.status])).toEqual([
      [50, "on_track"],
      [20, "behind"],
      [80, "ahead"],
      [50, "on_track"],
      [50, "neutral"],
      [95, "ahead"],
      [50, "neutral"],
    ]);
    expect(result.polylinePoints.startsWith("50,0 ")).toBe(true);
    expect(result.polylinePoints.endsWith(` 50,${7 * 56}`)).toBe(true);
  });

  it("clamps WBS label column width between min and max bounds", () => {
    expect(clampWbsLabelWidth(50)).toBe(MIN_WBS_LABEL_WIDTH);
    expect(clampWbsLabelWidth(1200)).toBe(MAX_WBS_LABEL_WIDTH);
    expect(clampWbsLabelWidth(340.6)).toBe(341);
    expect(DEFAULT_WBS_LABEL_WIDTH).toBeGreaterThanOrEqual(MIN_WBS_LABEL_WIDTH);
    expect(DEFAULT_WBS_LABEL_WIDTH).toBeLessThanOrEqual(MAX_WBS_LABEL_WIDTH);
  });
});
