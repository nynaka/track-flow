import { describe, expect, it } from "vitest";
import type { TaskStatus } from "../../src/frontend/src/types/api";
import {
  KANBAN_ALL_STATUSES,
  OTHER_TASK_STATUSES,
  TASK_STATUSES,
  countTasksByStatus,
  filterTasksByStatusTab,
  getTaskStatusBadgeClass,
  getTaskStatusColumnAccentClass,
  getTaskStatusLabel,
  groupTasksByStatus,
} from "../../src/frontend/src/utils/taskStatus";
import { buildTaskTree } from "../../src/frontend/src/utils/wbs";

describe("taskStatus utilities", () => {
  it("defines all 5 statuses and 4 non-in-progress statuses", () => {
    expect(TASK_STATUSES).toEqual(["new", "in_progress", "completed", "on_hold", "deferred"]);
    expect(OTHER_TASK_STATUSES).toEqual(["new", "completed", "on_hold", "deferred"]);
    expect(OTHER_TASK_STATUSES).not.toContain("in_progress");
  });

  it("maps each status to its Japanese label and static Tailwind badge classes", () => {
    const expectedLabels: Record<TaskStatus, string> = {
      new: "新規",
      in_progress: "進行中",
      completed: "完了",
      on_hold: "中断",
      deferred: "先送り",
    };
    for (const status of TASK_STATUSES) {
      expect(getTaskStatusLabel(status)).toBe(expectedLabels[status]);
      const badgeClass = getTaskStatusBadgeClass(status);
      expect(badgeClass).toContain("bg-");
      expect(badgeClass).toContain("text-");
    }
  });

  it("counts tasks by status and filters by tab", () => {
    const tasks = [
      { id: 1, status: "new" as TaskStatus },
      { id: 2, status: "new" as TaskStatus },
      { id: 3, status: "completed" as TaskStatus },
      { id: 4, status: "on_hold" as TaskStatus },
      { id: 5, status: "deferred" as TaskStatus },
    ];

    const counts = countTasksByStatus(tasks);
    expect(counts).toEqual({
      new: 2,
      in_progress: 0,
      completed: 1,
      on_hold: 1,
      deferred: 1,
    });

    expect(filterTasksByStatusTab(tasks, "all").map((t) => t.id)).toEqual([1, 2, 3, 4, 5]);
    expect(filterTasksByStatusTab(tasks, "new").map((t) => t.id)).toEqual([1, 2]);
    expect(filterTasksByStatusTab(tasks, "on_hold").map((t) => t.id)).toEqual([4]);
  });

  it("groups all tasks (including in_progress) into 5 Kanban columns in workflow order", () => {
    expect(KANBAN_ALL_STATUSES).toEqual(["new", "in_progress", "on_hold", "deferred", "completed"]);
    for (const status of KANBAN_ALL_STATUSES) {
      expect(getTaskStatusColumnAccentClass(status)).toContain("border-");
    }

    const grouped = groupTasksByStatus([
      { id: 1, status: "new" as TaskStatus },
      { id: 2, status: "completed" as TaskStatus },
      { id: 3, status: "new" as TaskStatus },
      { id: 4, status: "on_hold" as TaskStatus },
      { id: 5, status: "deferred" as TaskStatus },
      { id: 6, status: "in_progress" as TaskStatus },
    ]);

    expect(grouped.new.map((t) => t.id)).toEqual([1, 3]);
    expect(grouped.in_progress.map((t) => t.id)).toEqual([6]);
    expect(grouped.on_hold.map((t) => t.id)).toEqual([4]);
    expect(grouped.deferred.map((t) => t.id)).toEqual([5]);
    expect(grouped.completed.map((t) => t.id)).toEqual([2]);
  });

  it("promotes in_progress child to root when parent is filtered out", () => {
    const tree = buildTaskTree([
      {
        id: 2,
        parent_id: 1,
        parent_title: "New Parent",
        parent_status: "new" as TaskStatus,
        status: "in_progress" as TaskStatus,
      },
    ]);
    expect(tree).toHaveLength(1);
    expect(tree[0].depth).toBe(0);
    expect(tree[0].item.parent_id).toBe(1);
    expect(tree[0].item.parent_title).toBe("New Parent");
    expect(tree[0].item.parent_status).toBe("new");
  });
});
