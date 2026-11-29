import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes } from "../../src/frontend/node_modules/react-router-dom";
import { api, ApiError } from "../../src/frontend/src/api/client";
import { TaskDetailPage } from "../../src/frontend/src/pages/TaskDetailPage";
import type { TaskDetail, TaskSummary } from "../../src/frontend/src/types/api";

vi.mock("mermaid", () => ({
  default: {
    initialize: vi.fn(),
    render: vi.fn().mockResolvedValue({ svg: "<svg></svg>" }),
  },
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const PARENT_TASK: TaskDetail = {
  id: 42,
  parent_id: null,
  title: "親タスク",
  description: "親タスクの説明",
  status: "in_progress",
  priority: "normal",
  archive_state: "active",
  ancestors: [],
  children_ids: [101],
  work_items: [],
  comments: [],
  attachments: [],
  created_at: "2026-04-01T00:00:00Z",
  updated_at: "2026-04-01T00:00:00Z",
};

const EXISTING_CHILD: TaskSummary = {
  id: 101,
  parent_id: 42,
  parent_title: "親タスク",
  parent_status: "in_progress",
  title: "既存の子タスク",
  description: "",
  status: "in_progress",
  priority: "high",
  archive_state: "active",
  planned_start_date: "2026-04-02",
  planned_end_date: "2026-04-05",
  actual_start_date: null,
  actual_end_date: null,
  work_item_count: 2,
  created_at: "2026-04-01T01:00:00Z",
  updated_at: "2026-04-01T01:00:00Z",
};

const CREATED_CHILD: TaskSummary = {
  id: 102,
  parent_id: 42,
  parent_title: "親タスク",
  parent_status: "in_progress",
  title: "新しい子タスク",
  description: "子タスクの概要",
  status: "in_progress",
  priority: "highest",
  archive_state: "active",
  planned_start_date: null,
  planned_end_date: null,
  actual_start_date: null,
  actual_end_date: null,
  work_item_count: 0,
  created_at: "2026-04-01T02:00:00Z",
  updated_at: "2026-04-01T02:00:00Z",
};

function setInputValue(
  element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  value: string,
) {
  const proto =
    element instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : element instanceof HTMLSelectElement
        ? HTMLSelectElement.prototype
        : HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, "value");
  descriptor?.set?.call(element, value);
  element.dispatchEvent(new Event("input", { bubbles: true }));
  element.dispatchEvent(new Event("change", { bubbles: true }));
}

describe("TaskDetailPage child task creation", () => {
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

  it("renders existing child tasks and creates a new child task with parent_id set to current task", async () => {
    vi.spyOn(api, "getTask")
      .mockResolvedValueOnce(PARENT_TASK)
      .mockResolvedValueOnce({ ...PARENT_TASK, children_ids: [101, 102] });
    vi.spyOn(api, "listTasks")
      .mockResolvedValueOnce([EXISTING_CHILD])
      .mockResolvedValueOnce([EXISTING_CHILD, CREATED_CHILD]);
    vi.spyOn(api, "listFiles").mockResolvedValue([]);
    const createSpy = vi.spyOn(api, "createTask").mockResolvedValue(CREATED_CHILD);

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/tasks/42"]}>
          <Routes>
            <Route path="/tasks/:taskId" element={<TaskDetailPage />} />
          </Routes>
        </MemoryRouter>,
      );
      await Promise.resolve();
    });

    // Existing child task is listed with link
    const existingLink = Array.from(container.querySelectorAll("a")).find(
      (a) => a.textContent?.trim() === "既存の子タスク",
    );
    expect(existingLink).toBeDefined();
    expect(existingLink?.getAttribute("href")).toBe("/tasks/101");

    // Both "子タスクを追加" and "作業項目を追加" buttons exist
    const addChildBtn = Array.from(container.querySelectorAll("button")).find(
      (btn) => btn.textContent?.trim() === "子タスクを追加",
    );
    const addWorkItemBtn = Array.from(container.querySelectorAll("button")).find(
      (btn) => btn.textContent?.trim() === "作業項目を追加",
    );
    expect(addChildBtn).toBeDefined();
    expect(addWorkItemBtn).toBeDefined();

    // Open child task creation modal
    await act(async () => {
      addChildBtn?.click();
      await Promise.resolve();
    });

    const dialog = container.querySelector('[role="dialog"][aria-label="子タスクを追加"]');
    expect(dialog).not.toBeNull();
    expect(dialog?.textContent).toContain("#42 親タスク");

    const titleInput = dialog?.querySelector<HTMLInputElement>('input[type="text"]');
    const statusSelect = dialog?.querySelector<HTMLSelectElement>(
      'select[aria-label="子タスクのステータス"]',
    );
    const prioritySelect = dialog?.querySelector<HTMLSelectElement>(
      'select[aria-label="子タスクの優先度"]',
    );
    const descTextarea = dialog?.querySelector<HTMLTextAreaElement>("textarea");
    const form = dialog?.querySelector("form");

    expect(titleInput).not.toBeNull();
    expect(statusSelect).not.toBeNull();
    expect(prioritySelect).not.toBeNull();
    expect(descTextarea).not.toBeNull();

    await act(async () => {
      setInputValue(titleInput!, "新しい子タスク");
      setInputValue(statusSelect!, "in_progress");
      setInputValue(prioritySelect!, "highest");
      setInputValue(descTextarea!, "子タスクの概要");
      await Promise.resolve();
    });

    await act(async () => {
      form?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(createSpy).toHaveBeenCalledWith({
      title: "新しい子タスク",
      description: "子タスクの概要",
      parent_id: 42,
      status: "in_progress",
      priority: "highest",
    });

    // Modal closes, new child appears in list, and status notice with link is shown
    expect(container.querySelector('[role="dialog"][aria-label="子タスクを追加"]')).toBeNull();

    const createdLink = Array.from(container.querySelectorAll("a")).find(
      (a) => a.textContent?.trim() === "新しい子タスク",
    );
    expect(createdLink).toBeDefined();
    expect(createdLink?.getAttribute("href")).toBe("/tasks/102");

    const notice = container.querySelector('[role="status"]');
    expect(notice?.textContent).toContain("新しい子タスク");
    const noticeLink = notice?.querySelector("a");
    expect(noticeLink?.getAttribute("href")).toBe("/tasks/102");
  });

  it("shows error message when child task creation fails", async () => {
    vi.spyOn(api, "getTask").mockResolvedValue(PARENT_TASK);
    vi.spyOn(api, "listTasks").mockResolvedValue([]);
    vi.spyOn(api, "listFiles").mockResolvedValue([]);
    vi.spyOn(api, "createTask").mockRejectedValue(
      new ApiError(400, "VALIDATION_ERROR", "子タスクの作成に失敗しました。"),
    );

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/tasks/42"]}>
          <Routes>
            <Route path="/tasks/:taskId" element={<TaskDetailPage />} />
          </Routes>
        </MemoryRouter>,
      );
      await Promise.resolve();
    });

    const addChildBtn = Array.from(container.querySelectorAll("button")).find(
      (btn) => btn.textContent?.trim() === "子タスクを追加",
    );

    await act(async () => {
      addChildBtn?.click();
      await Promise.resolve();
    });

    const dialog = container.querySelector('[role="dialog"][aria-label="子タスクを追加"]');
    const titleInput = dialog?.querySelector<HTMLInputElement>('input[type="text"]');
    const form = dialog?.querySelector("form");

    await act(async () => {
      setInputValue(titleInput!, "失敗する子タスク");
      await Promise.resolve();
    });

    await act(async () => {
      form?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container.textContent).toContain("子タスクの作成に失敗しました。");
  });
});
