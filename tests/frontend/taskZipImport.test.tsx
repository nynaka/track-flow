import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "../../src/frontend/node_modules/react-router-dom";
import { api } from "../../src/frontend/src/api/client";
import { TaskZipImportModal } from "../../src/frontend/src/components/TaskZipImportModal";
import type { TaskSummary, TaskZipImportResult } from "../../src/frontend/src/types/api";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const SAMPLE_PARENTS: TaskSummary[] = [
  {
    id: 10,
    parent_id: null,
    parent_title: null,
    parent_status: null,
    title: "既存親タスク",
    description: "",
    status: "in_progress",
    priority: "normal",
    archive_state: "active",
    planned_start_date: null,
    planned_end_date: null,
    actual_start_date: null,
    actual_end_date: null,
    work_item_count: 0,
    created_at: "2026-11-01T00:00:00Z",
    updated_at: "2026-11-01T00:00:00Z",
  },
];

const SAMPLE_RESULT: TaskZipImportResult = {
  root_task_id: 99,
  root_task_title: "復元された親タスク",
  imported_tasks: 2,
  imported_work_items: 3,
  imported_comments: 1,
  imported_attachments: 2,
  reused_files: 1,
  warnings: [],
};

describe("TaskZipImportModal", () => {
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

  it("uploads selected task ZIP with optional parent_id and shows imported task link", async () => {
    const importSpy = vi.spyOn(api, "importTaskZip").mockResolvedValue(SAMPLE_RESULT);
    const onImported = vi.fn();
    const onClose = vi.fn();

    await act(async () => {
      root.render(
        <MemoryRouter>
          <TaskZipImportModal
            open={true}
            parentTasks={SAMPLE_PARENTS}
            onClose={onClose}
            onImported={onImported}
          />
        </MemoryRouter>,
      );
      await Promise.resolve();
    });

    const fileInput = container.querySelector<HTMLInputElement>("#task-zip-import-file");
    const parentSelect = container.querySelector<HTMLSelectElement>("#task-zip-import-parent");
    expect(fileInput).not.toBeNull();
    expect(parentSelect).not.toBeNull();

    const fakeFile = new File(["zip-bytes"], "task-1.zip", { type: "application/zip" });
    Object.defineProperty(fileInput!, "files", {
      value: [fakeFile],
      configurable: true,
    });

    await act(async () => {
      fileInput!.dispatchEvent(new Event("change", { bubbles: true }));
      await Promise.resolve();
    });

    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set;
      setter?.call(parentSelect!, "10");
      parentSelect!.dispatchEvent(new Event("change", { bubbles: true }));
      await Promise.resolve();
    });

    const form = container.querySelector("form");
    await act(async () => {
      form?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await Promise.resolve();
    });

    expect(importSpy).toHaveBeenCalledWith(fakeFile, 10);
    expect(onImported).toHaveBeenCalledWith(SAMPLE_RESULT);
    expect(container.textContent).toContain("復元された親タスク");
    expect(container.textContent).toContain("2 件");
    const detailLink = container.querySelector<HTMLAnchorElement>('a[href="/tasks/99"]');
    expect(detailLink).not.toBeNull();
  });
});
