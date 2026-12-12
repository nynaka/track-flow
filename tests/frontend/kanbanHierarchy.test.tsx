import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "../../src/frontend/node_modules/react-router-dom";
import { api } from "../../src/frontend/src/api/client";
import { OtherTaskListPage } from "../../src/frontend/src/pages/OtherTaskListPage";
import type { TaskSummary } from "../../src/frontend/src/types/api";
import { buildKanbanTaskTree } from "../../src/frontend/src/utils/taskStatus";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

function makeTask(id: number, overrides: Partial<TaskSummary> = {}): TaskSummary {
  return {
    id,
    parent_id: null,
    parent_title: null,
    parent_status: null,
    title: `タスク${id}`,
    description: "",
    status: "new",
    priority: "normal",
    archive_state: "active",
    sort_order: id,
    planned_start_date: null,
    planned_end_date: null,
    actual_start_date: null,
    actual_end_date: null,
    work_item_count: 0,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
    ...overrides,
  };
}

function createDragEvent(type: string, dataTransfer?: DataTransfer): Event {
  const ev = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(ev, "dataTransfer", {
    value:
      dataTransfer ??
      ({
        data: {} as Record<string, string>,
        effectAllowed: "move",
        dropEffect: "move",
        setData(k: string, v: string) {
          this.data[k] = v;
        },
        getData(k: string) {
          return this.data[k] ?? "";
        },
      } as unknown as DataTransfer),
  });
  return ev;
}

describe("buildKanbanTaskTree", () => {
  it("nests parent -> child -> grandchild within the same column and promotes tasks whose parent is outside", () => {
    const parent = makeTask(1, { title: "親" });
    const child = makeTask(2, { parent_id: 1, parent_title: "親", title: "子" });
    const grandchild = makeTask(3, { parent_id: 2, parent_title: "子", title: "孫" });
    const orphanChild = makeTask(4, {
      parent_id: 99,
      parent_title: "別カラムの親",
      parent_status: "in_progress",
      title: "別カラム親の子",
    });

    const tree = buildKanbanTaskTree([parent, child, grandchild, orphanChild]);
    expect(tree).toHaveLength(2);
    expect(tree[0].task.id).toBe(1);
    expect(tree[0].descendantCount).toBe(2);
    expect(tree[0].children).toHaveLength(1);
    expect(tree[0].children[0].task.id).toBe(2);
    expect(tree[0].children[0].descendantCount).toBe(1);
    expect(tree[0].children[0].children[0].task.id).toBe(3);
    expect(tree[0].children[0].children[0].descendantCount).toBe(0);
    expect(tree[1].task.id).toBe(4);
    expect(tree[1].children).toHaveLength(0);
  });
});

describe("OtherTaskListPage nested parent-child-grandchild Kanban display", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
  });

  it("renders child and grandchild tasks nested inside parent task card, supports collapse/expand, and keeps cross-column child at top level", async () => {
    const parent = makeTask(1, { title: "親タスク", status: "in_progress" });
    const child = makeTask(2, {
      parent_id: 1,
      parent_title: "親タスク",
      parent_status: "in_progress",
      title: "子タスク",
      status: "in_progress",
    });
    const grandchild = makeTask(3, {
      parent_id: 2,
      parent_title: "子タスク",
      parent_status: "in_progress",
      title: "孫タスク",
      status: "in_progress",
    });
    const crossColChild = makeTask(4, {
      parent_id: 1,
      parent_title: "親タスク",
      parent_status: "in_progress",
      title: "別カラムの子タスク",
      status: "new",
    });

    vi.spyOn(api, "listTasks").mockResolvedValue([parent, child, grandchild, crossColChild]);

    await act(async () => {
      root.render(
        <MemoryRouter>
          <OtherTaskListPage />
        </MemoryRouter>,
      );
      await Promise.resolve();
    });

    // Parent card (1) contains child container [data-children-of="1"] which contains child card (2),
    // which in turn contains [data-children-of="2"] containing grandchild card (3)
    const parentCard = container.querySelector<HTMLElement>('article[data-task-id="1"]');
    expect(parentCard).not.toBeNull();
    expect(parentCard!.dataset.depth).toBe("0");

    const parentChildrenBox = parentCard!.querySelector<HTMLElement>('[data-children-of="1"]');
    expect(parentChildrenBox).not.toBeNull();

    const childCard = parentChildrenBox!.querySelector<HTMLElement>('article[data-task-id="2"]');
    expect(childCard).not.toBeNull();
    expect(childCard!.dataset.depth).toBe("1");

    const childChildrenBox = childCard!.querySelector<HTMLElement>('[data-children-of="2"]');
    expect(childChildrenBox).not.toBeNull();

    const grandchildCard = childChildrenBox!.querySelector<HTMLElement>('article[data-task-id="3"]');
    expect(grandchildCard).not.toBeNull();
    expect(grandchildCard!.dataset.depth).toBe("2");

    // Cross-column child (4) is at top level (depth=0) in the "新規" column and shows parent link
    const newColumn = container.querySelector<HTMLElement>('section[aria-label="新規 カラム"]')!;
    const crossColCard = newColumn.querySelector<HTMLElement>('article[data-task-id="4"]');
    expect(crossColCard).not.toBeNull();
    expect(crossColCard!.dataset.depth).toBe("0");
    expect(crossColCard!.textContent).toContain("親:");
    expect(crossColCard!.textContent).toContain("親タスク");

    // Collapse parent's children -> child & grandchild hidden, then expand again
    const toggleBtn = parentCard!.querySelector<HTMLButtonElement>(
      'button[aria-label="親タスク の子タスクを折りたたむ"]',
    )!;
    expect(toggleBtn).not.toBeNull();
    act(() => {
      toggleBtn.click();
    });
    expect(container.querySelector('article[data-task-id="2"]')).toBeNull();
    expect(container.querySelector('article[data-task-id="3"]')).toBeNull();

    const expandBtn = parentCard!.querySelector<HTMLButtonElement>(
      'button[aria-label="親タスク の子タスクを展開"]',
    )!;
    act(() => {
      expandBtn.click();
    });
    expect(container.querySelector('article[data-task-id="2"]')).not.toBeNull();
    expect(container.querySelector('article[data-task-id="3"]')).not.toBeNull();
  });

  it("drags a nested child task to another column without dragging its parent", async () => {
    const parent = makeTask(1, { title: "親タスク", status: "new" });
    const child = makeTask(2, {
      parent_id: 1,
      parent_title: "親タスク",
      parent_status: "new",
      title: "子タスク",
      status: "new",
    });

    vi.spyOn(api, "listTasks").mockResolvedValue([parent, child]);
    const updateSpy = vi.spyOn(api, "updateTask").mockResolvedValue({
      id: 2,
      parent_id: 1,
      title: "子タスク",
      description: "",
      status: "completed",
      priority: "normal",
      archive_state: "active",
      ancestors: [],
      children_ids: [],
      work_items: [],
      comments: [],
      attachments: [],
      created_at: "2026-12-01T00:00:00Z",
      updated_at: "2026-12-01T00:00:00Z",
    });

    await act(async () => {
      root.render(
        <MemoryRouter>
          <OtherTaskListPage />
        </MemoryRouter>,
      );
      await Promise.resolve();
    });

    const childCard = container.querySelector<HTMLElement>('article[data-task-id="2"]')!;
    const completedCol = container.querySelector<HTMLElement>('section[aria-label="完了 カラム"]')!;
    const dt = createDragEvent("dragstart").dataTransfer!;

    await act(async () => {
      childCard.dispatchEvent(createDragEvent("dragstart", dt));
      completedCol.dispatchEvent(createDragEvent("dragover", dt));
      completedCol.dispatchEvent(createDragEvent("drop", dt));
      childCard.dispatchEvent(createDragEvent("dragend", dt));
      await Promise.resolve();
    });

    expect(updateSpy).toHaveBeenCalledTimes(1);
    expect(updateSpy).toHaveBeenCalledWith(2, { status: "completed" });
  });
});
