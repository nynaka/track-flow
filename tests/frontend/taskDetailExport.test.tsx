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

  it("displays task attachments in descending upload timestamp order in JST", async () => {
    const taskWithAttachment: TaskDetail = {
      ...SAMPLE_TASK,
      archive_state: "active",
      attachments: [
        {
          id: 301,
          task_id: 42,
          file_id: 77,
          display_filename: "older_task_guide.pdf",
          description: "",
          sha256_hash: "b".repeat(64),
          content_type: "application/pdf",
          file_size: 1024,
          deduplicated: false,
          created_at: "2026-04-02T01:15:00Z",
          updated_at: "2026-04-02T01:15:00Z",
        },
        {
          id: 302,
          task_id: 42,
          file_id: 78,
          display_filename: "newer_task_guide.pdf",
          description: "",
          sha256_hash: "c".repeat(64),
          content_type: "application/pdf",
          file_size: 2048,
          deduplicated: false,
          created_at: "2026-04-03T02:20:00Z",
          updated_at: "2026-04-03T02:20:00Z",
        },
      ],
    };
    vi.spyOn(api, "getTask").mockResolvedValue(taskWithAttachment);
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

    const text = container.textContent ?? "";
    expect(text).toContain("2026/04/02 10:15:00");
    expect(text).toContain("2026/04/03 11:20:00");
    expect(text.indexOf("newer_task_guide.pdf")).toBeLessThan(text.indexOf("older_task_guide.pdf"));
  });
});
