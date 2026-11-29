import { describe, expect, it } from "vitest";
import {
  addDays,
  applyBarDragDelta,
  buildTaskTree,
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
});
