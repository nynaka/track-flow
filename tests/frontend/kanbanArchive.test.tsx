import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "../../src/frontend/node_modules/react-router-dom";
import { api } from "../../src/frontend/src/api/client";
import { OtherTaskListPage } from "../../src/frontend/src/pages/OtherTaskListPage";
import type { TaskDetail, TaskSummary } from "../../src/frontend/src/types/api";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const SAMPLE_TASKS: TaskSummary[] = [
  {
    id: 1,
    parent_id: null,
    parent_title: null,
    parent_status: null,
    title: "完了済みタスクA",
    description: "完了後のタスク",
    status: "completed",
    priority: "normal",
    archive_state: "active",
    planned_start_date: null,
    planned_end_date: null,
    actual_start_date: null,
    actual_end_date: null,
    work_item_count: 1,
    created_at: "2026-11-20T00:00:00Z",
    updated_at: "2026-11-25T00:00:00Z",
  },
  {
    id: 2,
    parent_id: null,
    parent_title: null,
    parent_status: null,
    title: "復活候補タスクB",
    description: "もしかしたら戻すタスク",
    status: "on_hold",
    priority: "high",
    archive_state: "archive",
    planned_start_date: null,
    planned_end_date: null,
    actual_start_date: null,
    actual_end_date: null,
    work_item_count: 0,
    created_at: "2026-11-18T00:00:00Z",
    updated_at: "2026-11-24T00:00:00Z",
  },
  {
    id: 3,
    parent_id: null,
    parent_title: null,
    parent_status: null,
    title: "検索保管タスクC",
    description: "過去データ検索用",
    status: "completed",
    priority: "low",
    archive_state: "deep_archive",
    planned_start_date: null,
    planned_end_date: null,
    actual_start_date: null,
    actual_end_date: null,
    work_item_count: 2,
    created_at: "2026-11-10T00:00:00Z",
    updated_at: "2026-11-15T00:00:00Z",
  },
];

describe("OtherTaskListPage Archive and Deep Archive containers", () => {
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

  it("separates active board, Archive, and Deep Archive and moves tasks without altering status", async () => {
    vi.spyOn(api, "listTasks").mockResolvedValue(SAMPLE_TASKS);
    const updateSpy = vi
      .spyOn(api, "updateTask")
      .mockResolvedValue({} as unknown as TaskDetail);

    await act(async () => {
      root.render(
        <MemoryRouter>
          <OtherTaskListPage />
        </MemoryRouter>,
      );
      await Promise.resolve();
    });

    // 3 container tabs exist
    const tabs = Array.from(container.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    expect(tabs.map((t) => t.textContent?.trim())).toEqual([
      "カンバンボード1",
      "Archive1",
      "Deep Archive1",
    ]);

    // Active board shows task 1, not archived tasks
    expect(container.textContent).toContain("完了済みタスクA");
    expect(container.textContent).not.toContain("復活候補タスクB");
    expect(container.textContent).not.toContain("検索保管タスクC");

    // Archive button on task 1 moves it to Archive
    const archiveBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="完了済みタスクA を Archive へ格納"]',
    );
    expect(archiveBtn).not.toBeNull();

    await act(async () => {
      archiveBtn?.click();
      await Promise.resolve();
    });

    expect(updateSpy).toHaveBeenCalledWith(1, { archive_state: "archive" });
    const board = container.querySelector('[aria-label="ステータス別カンバンボード"]');
    expect(board?.textContent ?? "").not.toContain("完了済みタスクA");

    // Switch to Archive tab and verify both task 1 and task 2 appear
    const archiveTab = tabs[1];
    await act(async () => {
      archiveTab.click();
      await Promise.resolve();
    });

    expect(container.textContent).toContain("完了済みタスクA");
    expect(container.textContent).toContain("復活候補タスクB");

    // Switch to Deep Archive tab and verify task 3 appears
    const deepArchiveTab = tabs[2];
    await act(async () => {
      deepArchiveTab.click();
      await Promise.resolve();
    });

    expect(container.textContent).toContain("検索保管タスクC");
  });
});
