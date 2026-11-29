import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "../../src/frontend/node_modules/react-router-dom";
import { api } from "../../src/frontend/src/api/client";
import { OtherTaskListPage } from "../../src/frontend/src/pages/OtherTaskListPage";
import { TaskListPage } from "../../src/frontend/src/pages/TaskListPage";
import type { TaskSummary } from "../../src/frontend/src/types/api";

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
    status: "in_progress",
    priority: "normal",
    archive_state: "active",
    sort_order: id,
    planned_start_date: "2026-11-01",
    planned_end_date: "2026-11-05",
    actual_start_date: null,
    actual_end_date: null,
    work_item_count: 1,
    created_at: "2026-11-01T00:00:00Z",
    updated_at: "2026-11-01T00:00:00Z",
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

describe("Task drag-and-drop reordering in WBS and Kanban", () => {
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

  it("reorders tasks via drag-and-drop in TaskListPage WBS", async () => {
    const t1 = makeTask(1, { title: "WBSタスクA", sort_order: 0 });
    const t2 = makeTask(2, { title: "WBSタスクB", sort_order: 1 });
    vi.spyOn(api, "listTasks").mockResolvedValue([t1, t2]);
    const reorderSpy = vi.spyOn(api, "reorderTasks").mockResolvedValue([t2, t1]);

    await act(async () => {
      root.render(
        <MemoryRouter>
          <TaskListPage />
        </MemoryRouter>,
      );
      await Promise.resolve();
    });

    const wbsDraggableRows = Array.from(
      container.querySelectorAll<HTMLElement>('[draggable="true"]'),
    );
    expect(wbsDraggableRows.length).toBeGreaterThanOrEqual(2);

    const dt = createDragEvent("dragstart").dataTransfer!;
    await act(async () => {
      wbsDraggableRows[0].dispatchEvent(createDragEvent("dragstart", dt));
      wbsDraggableRows[1].dispatchEvent(createDragEvent("dragover", dt));
      wbsDraggableRows[1].dispatchEvent(createDragEvent("drop", dt));
      wbsDraggableRows[0].dispatchEvent(createDragEvent("dragend", dt));
      await Promise.resolve();
    });

    expect(reorderSpy).toHaveBeenCalledWith([2, 1]);
  });

  it("reorders tasks within the same Kanban column and within Archive container", async () => {
    const t1 = makeTask(1, { title: "新規A", status: "new", archive_state: "active", sort_order: 0 });
    const t2 = makeTask(2, { title: "新規B", status: "new", archive_state: "active", sort_order: 1 });
    const t3 = makeTask(3, { title: "アーカイブA", status: "completed", archive_state: "archive", sort_order: 2 });
    const t4 = makeTask(4, { title: "アーカイブB", status: "completed", archive_state: "archive", sort_order: 3 });

    vi.spyOn(api, "listTasks").mockResolvedValue([t1, t2, t3, t4]);
    const reorderSpy = vi.spyOn(api, "reorderTasks").mockResolvedValue([t2, t1, t3, t4]);

    await act(async () => {
      root.render(
        <MemoryRouter>
          <OtherTaskListPage />
        </MemoryRouter>,
      );
      await Promise.resolve();
    });

    const cards = Array.from(container.querySelectorAll<HTMLElement>('article[draggable="true"]'));
    expect(cards.length).toBe(2);

    const dt1 = createDragEvent("dragstart").dataTransfer!;
    await act(async () => {
      cards[0].dispatchEvent(createDragEvent("dragstart", dt1));
      cards[1].dispatchEvent(createDragEvent("dragover", dt1));
      cards[1].dispatchEvent(createDragEvent("drop", dt1));
      cards[0].dispatchEvent(createDragEvent("dragend", dt1));
      await Promise.resolve();
    });

    expect(reorderSpy).toHaveBeenCalledWith([2, 1]);

    // Switch to Archive tab and reorder cards inside Archive
    const archiveTab = Array.from(
      container.querySelectorAll<HTMLButtonElement>('[role="tab"]'),
    )[1];
    await act(async () => {
      archiveTab.click();
      await Promise.resolve();
    });

    const archiveCards = Array.from(
      container.querySelectorAll<HTMLElement>('article[draggable="true"]'),
    );
    expect(archiveCards.length).toBe(2);

    const dt2 = createDragEvent("dragstart").dataTransfer!;
    await act(async () => {
      archiveCards[0].dispatchEvent(createDragEvent("dragstart", dt2));
      archiveCards[1].dispatchEvent(createDragEvent("dragover", dt2));
      archiveCards[1].dispatchEvent(createDragEvent("drop", dt2));
      archiveCards[0].dispatchEvent(createDragEvent("dragend", dt2));
      await Promise.resolve();
    });

    expect(reorderSpy).toHaveBeenLastCalledWith([4, 3]);
  });
});
