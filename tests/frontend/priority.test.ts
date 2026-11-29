import { describe, expect, it } from "vitest";
import {
  PRIORITIES,
  getPriorityBadgeClass,
  getPriorityCardClass,
  getPriorityLabel,
  getPrioritySurfaceClass,
} from "../../src/frontend/src/utils/priority";

describe("priority utilities", () => {
  it("defines the 4 priorities in descending order", () => {
    expect(PRIORITIES).toEqual(["highest", "high", "normal", "low"]);
  });

  it("returns Japanese labels for all 4 priorities", () => {
    expect(getPriorityLabel("highest")).toBe("最優先");
    expect(getPriorityLabel("high")).toBe("高優先");
    expect(getPriorityLabel("normal")).toBe("普通");
    expect(getPriorityLabel("low")).toBe("低優先");
  });

  it("returns distinct static Tailwind classes for badges, cards, and WBS rows", () => {
    const badges = new Set(PRIORITIES.map((p) => getPriorityBadgeClass(p)));
    const cards = new Set(PRIORITIES.map((p) => getPriorityCardClass(p)));
    const surfaces = new Set(PRIORITIES.map((p) => getPrioritySurfaceClass(p)));

    expect(badges.size).toBe(4);
    expect(cards.size).toBe(4);
    expect(surfaces.size).toBe(4);
  });
});
