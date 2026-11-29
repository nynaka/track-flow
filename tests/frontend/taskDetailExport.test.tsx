import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes } from "../../src/frontend/node_modules/react-router-dom";
import { api } from "../../src/frontend/src/api/client";
import { TaskDetailPage } from "../../src/frontend/src/pages/TaskDetailPage";
import type { TaskDetail } from "../../src/frontend/src/types/api";

vi.mock("mermaid", () => ({
  default: {
    initialize: vi.fn(),
    render: vi.fn().mockResolvedValue({ svg: "<svg></svg>" }),
  },
}));

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const SAMPLE_TASK: TaskDetail = {
  id: 42,
  parent_id: null,
  title: "エクスポート確認タスク",
  description: "説明文",
  status: "in_progress",
  priority: "normal",
  ancestors: [],
  children_ids: [],
  work_items: [],
  comments: [],
  attachments: [],
  created_at: "2026-04-01T00:00:00Z",
  updated_at: "2026-04-01T00:00:00Z",
};

describe("TaskDetailPage export button", () => {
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

  it("builds task export URL", () => {
    expect(api.getTaskExportUrl(42)).toBe("/api/v1/tasks/42/export");
  });

  it("renders the export button immediately to the right of the delete button", async () => {
    vi.spyOn(api, "getTask").mockResolvedValue(SAMPLE_TASK);
    vi.spyOn(api, "listTasks").mockResolvedValue([]);
    vi.spyOn(api, "listFiles").mockResolvedValue([]);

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

    const deleteButton = Array.from(container.querySelectorAll("button")).find(
      (btn) => btn.textContent?.trim() === "削除",
    );
    expect(deleteButton).toBeDefined();

    const nextEl = deleteButton?.nextElementSibling as HTMLAnchorElement | null;
    expect(nextEl).not.toBeNull();
    expect(nextEl?.tagName).toBe("A");
    expect(nextEl?.textContent?.trim()).toBe("エクスポート");
    expect(nextEl?.getAttribute("href")).toBe("/api/v1/tasks/42/export");
  });
});
