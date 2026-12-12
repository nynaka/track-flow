import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes } from "../../src/frontend/node_modules/react-router-dom";
import { api } from "../../src/frontend/src/api/client";
import { WorkItemModal } from "../../src/frontend/src/components/WorkItemModal";
import { TaskDetailPage } from "../../src/frontend/src/pages/TaskDetailPage";
import type { StoredFile, TaskDetail, WorkItemDetail } from "../../src/frontend/src/types/api";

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

function setFileInputFiles(input: HTMLInputElement, file: File) {
  Object.defineProperty(input, "files", {
    configurable: true,
    value: [file],
  });
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

const STORED_FILE: StoredFile = {
  id: 77,
  folder_id: null,
  sha256_hash: "f".repeat(64),
  original_filename: "shared-doc.pdf",
  description: "共有資料",
  content_type: "application/pdf",
  file_size: 4096,
  reference_count: 1,
  created_at: "2026-06-01T00:00:00Z",
};

const SAMPLE_TASK: TaskDetail = {
  id: 42,
  parent_id: null,
  title: "添付テストタスク",
  description: "タスク概要",
  status: "in_progress",
  priority: "normal",
  archive_state: "active",
  ancestors: [],
  children_ids: [],
  work_items: [],
  comments: [],
  attachments: [
    {
      id: 501,
      task_id: 42,
      file_id: 77,
      display_filename: "existing-task.pdf",
      description: "元のタスク添付説明",
      sha256_hash: "a".repeat(64),
      content_type: "application/pdf",
      file_size: 2048,
      deduplicated: false,
      created_at: "2026-06-01T00:00:00Z",
      updated_at: "2026-06-01T00:00:00Z",
    },
  ],
  created_at: "2026-06-01T00:00:00Z",
  updated_at: "2026-06-01T00:00:00Z",
};

const SAMPLE_WORK_ITEM: WorkItemDetail = {
  id: 10,
  task_id: 42,
  title: "添付テスト作業項目",
  description: "作業項目説明",
  priority: "normal",
  planned_start_date: "2026-06-01",
  planned_end_date: "2026-06-10",
  actual_start_date: null,
  actual_end_date: null,
  progress: 0,
  sort_order: 0,
  attachment_count: 1,
  comment_count: 0,
  created_at: "2026-06-01T00:00:00Z",
  updated_at: "2026-06-01T00:00:00Z",
  attachments: [
    {
      id: 601,
      work_item_id: 10,
      file_id: 77,
      display_filename: "existing-wi.pdf",
      description: "元の作業項目添付説明",
      sha256_hash: "b".repeat(64),
      content_type: "application/pdf",
      file_size: 1024,
      deduplicated: false,
      created_at: "2026-06-01T00:00:00Z",
      updated_at: "2026-06-01T00:00:00Z",
    },
  ],
  comments: [],
};

describe("Dedicated attachment dialogs", () => {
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

  it("TaskDetailPage displays attachments read-only and uploads, links, and edits descriptions via dedicated dialogs", async () => {
    vi.spyOn(api, "getTask").mockResolvedValue(SAMPLE_TASK);
    vi.spyOn(api, "listTasks").mockResolvedValue([]);
    vi.spyOn(api, "listFiles").mockResolvedValue([STORED_FILE]);
    vi.spyOn(api, "listFileFolders").mockResolvedValue([]);
    vi.spyOn(api, "listRetrospectives").mockResolvedValue([]);

    const uploadSpy = vi.spyOn(api, "uploadTaskAttachment").mockResolvedValue({
      ...SAMPLE_TASK.attachments[0],
      id: 502,
      display_filename: "new-upload.txt",
      description: "アップロード説明",
    });
    const linkSpy = vi.spyOn(api, "linkExistingFileToTask").mockResolvedValue({
      ...SAMPLE_TASK.attachments[0],
      id: 503,
      display_filename: "shared-doc.pdf",
      description: "リンク説明",
    });
    const updateSpy = vi.spyOn(api, "updateTaskAttachment").mockResolvedValue({
      ...SAMPLE_TASK.attachments[0],
      description: "更新後のタスク添付説明",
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

    // No inline file input or inline upload form is rendered by default
    expect(container.querySelector('input[type="file"]')).toBeNull();
    expect(container.textContent).toContain("existing-task.pdf");
    expect(container.textContent).toContain("元のタスク添付説明");

    // 1. Open upload dialog
    const openUploadBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "ファイルをアップロード",
    );
    expect(openUploadBtn).toBeDefined();

    act(() => {
      openUploadBtn!.click();
    });

    const uploadDialog = container.querySelector<HTMLElement>(
      '[role="dialog"][aria-label="ファイルをアップロード"]',
    );
    expect(uploadDialog).not.toBeNull();

    // Default mode is write (textarea visible), supports split toggle, backdrop click does NOT close, "×" closes
    expect(uploadDialog!.querySelector("textarea")).not.toBeNull();
    const splitBtn = Array.from(uploadDialog!.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "分割",
    );
    expect(splitBtn).toBeDefined();
    act(() => {
      splitBtn!.click();
    });
    expect(uploadDialog!.querySelector("textarea")).not.toBeNull();

    act(() => {
      uploadDialog!.click();
    });
    expect(
      container.querySelector('[role="dialog"][aria-label="ファイルをアップロード"]'),
    ).not.toBeNull();

    const closeUploadBtn = uploadDialog!.querySelector<HTMLButtonElement>(
      'button[aria-label="閉じる"]',
    )!;
    act(() => {
      closeUploadBtn.click();
    });
    expect(
      container.querySelector('[role="dialog"][aria-label="ファイルをアップロード"]'),
    ).toBeNull();

    // Re-open upload dialog and submit
    act(() => {
      openUploadBtn!.click();
    });
    const reopenUploadDialog = container.querySelector<HTMLElement>(
      '[role="dialog"][aria-label="ファイルをアップロード"]',
    )!;
    const file = new File(["hello"], "new-upload.txt", { type: "text/plain" });
    const fileInput = reopenUploadDialog.querySelector<HTMLInputElement>('input[type="file"]')!;
    const descTextarea = reopenUploadDialog.querySelector<HTMLTextAreaElement>("textarea")!;

    act(() => {
      setFileInputFiles(fileInput, file);
      setTextareaValue(descTextarea, "アップロード説明");
    });

    await act(async () => {
      reopenUploadDialog
        .querySelector("form")!
        .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(uploadSpy).toHaveBeenCalledWith(42, file, "アップロード説明");
    expect(
      container.querySelector('[role="dialog"][aria-label="ファイルをアップロード"]'),
    ).toBeNull();

    // 2. Open link existing file dialog
    const openLinkBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "既存ファイルをリンク",
    )!;
    expect(openLinkBtn).toBeDefined();

    await act(async () => {
      openLinkBtn.click();
      await Promise.resolve();
    });

    const linkDialog = container.querySelector<HTMLElement>(
      '[role="dialog"][aria-label="既存ファイルをリンク"]',
    )!;
    expect(linkDialog).not.toBeNull();

    const pickerTrigger = linkDialog.querySelector<HTMLButtonElement>(
      'button[aria-label="既存ファイル選択"]',
    )!;
    await act(async () => {
      pickerTrigger.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    const listSection = container.querySelector('section[aria-label="ファイル一覧"]')!;
    const fileRowBtn = Array.from(listSection.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("shared-doc.pdf"),
    )!;
    act(() => {
      fileRowBtn.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    });

    const linkDescTextarea = linkDialog.querySelector<HTMLTextAreaElement>("textarea")!;
    act(() => {
      setTextareaValue(linkDescTextarea, "リンク説明");
    });

    await act(async () => {
      linkDialog
        .querySelector("form")!
        .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(linkSpy).toHaveBeenCalledWith(42, { file_id: 77, description: "リンク説明" });
    expect(
      container.querySelector('[role="dialog"][aria-label="既存ファイルをリンク"]'),
    ).toBeNull();

    // 3. Edit attachment description via dedicated dialog
    const editDescBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "説明編集",
    )!;
    act(() => {
      editDescBtn.click();
    });

    const editDialog = container.querySelector<HTMLElement>(
      '[role="dialog"][aria-label="添付ファイルの説明を編集"]',
    )!;
    expect(editDialog).not.toBeNull();
    expect(editDialog.textContent).toContain("existing-task.pdf");

    const editTextarea = editDialog.querySelector<HTMLTextAreaElement>("textarea")!;
    expect(editTextarea.value).toBe("元のタスク添付説明");

    act(() => {
      setTextareaValue(editTextarea, "更新後のタスク添付説明");
    });

    await act(async () => {
      editDialog
        .querySelector("form")!
        .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(updateSpy).toHaveBeenCalledWith(501, { description: "更新後のタスク添付説明" });
    expect(
      container.querySelector('[role="dialog"][aria-label="添付ファイルの説明を編集"]'),
    ).toBeNull();
  });

  it("WorkItemModal displays attachments read-only and uploads and edits descriptions via dedicated dialogs", async () => {
    vi.spyOn(api, "listFiles").mockResolvedValue([STORED_FILE]);
    const onUpdated = vi.fn().mockResolvedValue(undefined);
    const uploadSpy = vi.spyOn(api, "uploadAttachment").mockResolvedValue({
      ...SAMPLE_WORK_ITEM.attachments[0],
      id: 602,
      display_filename: "wi-upload.txt",
      description: "WIアップロード説明",
    });
    const updateSpy = vi.spyOn(api, "updateAttachment").mockResolvedValue({
      ...SAMPLE_WORK_ITEM.attachments[0],
      description: "更新後のWI説明",
    });

    await act(async () => {
      root.render(
        <WorkItemModal item={SAMPLE_WORK_ITEM} onClose={vi.fn()} onUpdated={onUpdated} />,
      );
      await Promise.resolve();
    });

    // No inline file input
    expect(container.querySelector('input[type="file"]')).toBeNull();
    expect(container.textContent).toContain("existing-wi.pdf");

    // Upload via dialog
    const openUploadBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "ファイルをアップロード",
    )!;
    act(() => {
      openUploadBtn.click();
    });

    const uploadDialog = container.querySelector<HTMLElement>(
      '[role="dialog"][aria-label="ファイルをアップロード"]',
    )!;
    expect(uploadDialog).not.toBeNull();
    const file = new File(["wi"], "wi-upload.txt", { type: "text/plain" });
    act(() => {
      setFileInputFiles(uploadDialog.querySelector<HTMLInputElement>('input[type="file"]')!, file);
      setTextareaValue(
        uploadDialog.querySelector<HTMLTextAreaElement>("textarea")!,
        "WIアップロード説明",
      );
    });

    await act(async () => {
      uploadDialog
        .querySelector("form")!
        .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(uploadSpy).toHaveBeenCalledWith(10, file, "WIアップロード説明");
    expect(onUpdated).toHaveBeenCalledTimes(1);

    // Edit description via dialog
    const editDescBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "説明編集",
    )!;
    act(() => {
      editDescBtn.click();
    });

    const editDialog = container.querySelector<HTMLElement>(
      '[role="dialog"][aria-label="添付ファイルの説明を編集"]',
    )!;
    expect(editDialog).not.toBeNull();
    const editTextarea = editDialog.querySelector<HTMLTextAreaElement>("textarea")!;
    expect(editTextarea.value).toBe("元の作業項目添付説明");

    act(() => {
      setTextareaValue(editTextarea, "更新後のWI説明");
    });

    await act(async () => {
      editDialog
        .querySelector("form")!
        .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(updateSpy).toHaveBeenCalledWith(601, { description: "更新後のWI説明" });
    expect(onUpdated).toHaveBeenCalledTimes(2);
  });
});
