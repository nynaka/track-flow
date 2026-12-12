import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes } from "../../src/frontend/node_modules/react-router-dom";
import { api } from "../../src/frontend/src/api/client";
import { WorkItemModal } from "../../src/frontend/src/components/WorkItemModal";
import { TaskDetailPage } from "../../src/frontend/src/pages/TaskDetailPage";
import type { TaskDetail, WorkItemDetail } from "../../src/frontend/src/types/api";

vi.mock("mermaid", () => ({
  default: {
    initialize: vi.fn(),
    render: vi.fn().mockResolvedValue({ svg: "<svg></svg>" }),
  },
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

function setTextareaValue(element: HTMLTextAreaElement, value: string) {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value");
  descriptor?.set?.call(element, value);
  element.dispatchEvent(new Event("input", { bubbles: true }));
  element.dispatchEvent(new Event("change", { bubbles: true }));
}

const SAMPLE_TASK: TaskDetail = {
  id: 42,
  parent_id: null,
  title: "コメント対象タスク",
  description: "タスク概要",
  status: "in_progress",
  priority: "normal",
  archive_state: "active",
  ancestors: [],
  children_ids: [],
  work_items: [],
  comments: [
    {
      id: 201,
      body: "既存のタスクコメント",
      tags: ["keep"],
      created_at: "2026-06-01T00:00:00Z",
      updated_at: "2026-06-01T00:00:00Z",
    },
  ],
  attachments: [],
  created_at: "2026-06-01T00:00:00Z",
  updated_at: "2026-06-01T00:00:00Z",
};

const SAMPLE_WORK_ITEM: WorkItemDetail = {
  id: 10,
  task_id: 42,
  title: "コメント対象作業項目",
  description: "作業項目説明",
  priority: "normal",
  planned_start_date: "2026-06-01",
  planned_end_date: "2026-06-10",
  actual_start_date: null,
  actual_end_date: null,
  progress: 0,
  sort_order: 0,
  attachment_count: 0,
  comment_count: 1,
  created_at: "2026-06-01T00:00:00Z",
  updated_at: "2026-06-01T00:00:00Z",
  attachments: [],
  comments: [
    {
      id: 301,
      body: "既存の作業項目コメント",
      tags: ["problem"],
      created_at: "2026-06-01T00:00:00Z",
      updated_at: "2026-06-01T00:00:00Z",
    },
  ],
};

describe("Dedicated comment editor dialog", () => {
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

  it("TaskDetailPage displays comments read-only and creates/edits via dedicated dialog with split support and close button only", async () => {
    vi.spyOn(api, "getTask").mockResolvedValue(SAMPLE_TASK);
    vi.spyOn(api, "listTasks").mockResolvedValue([]);
    vi.spyOn(api, "listFiles").mockResolvedValue([]);
    vi.spyOn(api, "listRetrospectives").mockResolvedValue([]);
    const createSpy = vi.spyOn(api, "createTaskComment").mockResolvedValue({
      id: 202,
      body: "新しいタスクコメント",
      tags: ["try"],
      created_at: "2026-06-02T00:00:00Z",
      updated_at: "2026-06-02T00:00:00Z",
    });
    const updateSpy = vi.spyOn(api, "updateTaskComment").mockResolvedValue({
      id: 201,
      body: "更新後のタスクコメント",
      tags: ["keep"],
      created_at: "2026-06-01T00:00:00Z",
      updated_at: "2026-06-02T01:00:00Z",
    });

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

    // Comments section does not render an inline comment submit button or editor
    const inlineSubmitBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "コメント投稿",
    );
    expect(inlineSubmitBtn).toBeUndefined();
    expect(container.textContent).toContain("既存のタスクコメント");

    // Open create dialog via "コメントを追加" button
    const addCommentBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "コメントを追加",
    );
    expect(addCommentBtn).toBeDefined();

    await act(async () => {
      addCommentBtn!.click();
      await Promise.resolve();
    });

    const createDialog = container.querySelector<HTMLElement>(
      '[role="dialog"][aria-label="コメントを追加"]',
    );
    expect(createDialog).not.toBeNull();

    // Default mode is write (textarea visible), and user can switch to split mode
    const textarea = createDialog!.querySelector<HTMLTextAreaElement>("textarea");
    expect(textarea).not.toBeNull();
    const splitBtn = Array.from(createDialog!.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "分割",
    );
    expect(splitBtn).toBeDefined();
    act(() => {
      splitBtn!.click();
    });
    expect(createDialog!.querySelector("textarea")).not.toBeNull();

    // Clicking backdrop does NOT close the dialog
    act(() => {
      createDialog!.click();
    });
    expect(
      container.querySelector('[role="dialog"][aria-label="コメントを追加"]'),
    ).not.toBeNull();

    // Clicking "×" button closes the dialog
    const closeBtn = createDialog!.querySelector<HTMLButtonElement>('button[aria-label="閉じる"]');
    expect(closeBtn).not.toBeNull();
    act(() => {
      closeBtn!.click();
    });
    expect(container.querySelector('[role="dialog"][aria-label="コメントを追加"]')).toBeNull();

    // Re-open create dialog and submit a comment with a tag
    act(() => {
      addCommentBtn!.click();
    });
    const reopenDialog = container.querySelector<HTMLElement>(
      '[role="dialog"][aria-label="コメントを追加"]',
    )!;
    const tryTagBtn = Array.from(reopenDialog.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Try"),
    )!;
    const reopenTextarea = reopenDialog.querySelector<HTMLTextAreaElement>("textarea")!;
    const createForm = reopenDialog.querySelector("form")!;

    act(() => {
      tryTagBtn.click();
      setTextareaValue(reopenTextarea, "新しいタスクコメント");
    });

    await act(async () => {
      createForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(createSpy).toHaveBeenCalledWith(42, "新しいタスクコメント", ["try"]);
    expect(container.querySelector('[role="dialog"][aria-label="コメントを追加"]')).toBeNull();

    // Open edit dialog for existing comment
    const commentCard = Array.from(container.querySelectorAll("div")).find(
      (el) =>
        el.className.includes("rounded-xl border border-slate-200 p-4") &&
        el.textContent?.includes("既存のタスクコメント"),
    )!;
    const editBtn = Array.from(commentCard.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "編集",
    );
    expect(editBtn).toBeDefined();
    act(() => {
      editBtn!.click();
    });

    const editDialog = container.querySelector<HTMLElement>(
      '[role="dialog"][aria-label="コメントを編集"]',
    );
    expect(editDialog).not.toBeNull();
    const editTextarea = editDialog!.querySelector<HTMLTextAreaElement>("textarea")!;
    expect(editTextarea.value).toBe("既存のタスクコメント");

    act(() => {
      setTextareaValue(editTextarea, "更新後のタスクコメント");
    });

    const editForm = editDialog!.querySelector("form")!;
    await act(async () => {
      editForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(updateSpy).toHaveBeenCalledWith(201, "更新後のタスクコメント", ["keep"]);
    expect(container.querySelector('[role="dialog"][aria-label="コメントを編集"]')).toBeNull();
  });

  it("WorkItemModal displays comments read-only and creates/edits via dedicated dialog", async () => {
    vi.spyOn(api, "listFiles").mockResolvedValue([]);
    const onUpdated = vi.fn().mockResolvedValue(undefined);
    const createSpy = vi.spyOn(api, "createWorkItemComment").mockResolvedValue({
      id: 302,
      body: "新しい作業項目コメント",
      tags: [],
      created_at: "2026-06-02T00:00:00Z",
      updated_at: "2026-06-02T00:00:00Z",
    });
    const updateSpy = vi.spyOn(api, "updateWorkItemComment").mockResolvedValue({
      id: 301,
      body: "更新後の作業項目コメント",
      tags: ["problem"],
      created_at: "2026-06-01T00:00:00Z",
      updated_at: "2026-06-02T01:00:00Z",
    });

    await act(async () => {
      root.render(
        <WorkItemModal item={SAMPLE_WORK_ITEM} onClose={vi.fn()} onUpdated={onUpdated} />,
      );
      await Promise.resolve();
    });

    // No inline comment submit button
    expect(
      Array.from(container.querySelectorAll("button")).find(
        (b) => b.textContent?.trim() === "コメント投稿",
      ),
    ).toBeUndefined();
    expect(container.textContent).toContain("既存の作業項目コメント");

    // Open create comment dialog on top of WorkItemModal
    const addBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "コメントを追加",
    )!;
    expect(addBtn).toBeDefined();

    act(() => {
      addBtn.click();
    });

    const createDialog = container.querySelector<HTMLElement>(
      '[role="dialog"][aria-label="コメントを追加"]',
    )!;
    expect(createDialog).not.toBeNull();
    const textarea = createDialog.querySelector<HTMLTextAreaElement>("textarea")!;
    act(() => {
      setTextareaValue(textarea, "新しい作業項目コメント");
    });

    await act(async () => {
      createDialog
        .querySelector("form")!
        .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(createSpy).toHaveBeenCalledWith(10, "新しい作業項目コメント", []);
    expect(onUpdated).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[role="dialog"][aria-label="コメントを追加"]')).toBeNull();

    // Open edit comment dialog
    const commentCard = Array.from(container.querySelectorAll("div")).find(
      (el) =>
        el.className.includes("rounded-xl border border-slate-200 p-3") &&
        el.textContent?.includes("既存の作業項目コメント"),
    )!;
    const editBtn = Array.from(commentCard.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "編集",
    )!;
    act(() => {
      editBtn.click();
    });

    const editDialog = container.querySelector<HTMLElement>(
      '[role="dialog"][aria-label="コメントを編集"]',
    )!;
    expect(editDialog).not.toBeNull();
    const editTextarea = editDialog.querySelector<HTMLTextAreaElement>("textarea")!;
    expect(editTextarea.value).toBe("既存の作業項目コメント");

    act(() => {
      setTextareaValue(editTextarea, "更新後の作業項目コメント");
    });

    await act(async () => {
      editDialog
        .querySelector("form")!
        .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(updateSpy).toHaveBeenCalledWith(301, "更新後の作業項目コメント", ["problem"]);
    expect(onUpdated).toHaveBeenCalledTimes(2);
    expect(container.querySelector('[role="dialog"][aria-label="コメントを編集"]')).toBeNull();
  });
});
