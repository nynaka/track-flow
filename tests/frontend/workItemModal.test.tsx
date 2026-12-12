import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../src/frontend/src/api/client";
import { WorkItemModal } from "../../src/frontend/src/components/WorkItemModal";
import type { WorkItemDetail } from "../../src/frontend/src/types/api";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

describe("WorkItemModal progress auto-completion", () => {
  let container: HTMLDivElement;
  let root: Root;

  const baseItem: WorkItemDetail = {
    id: 10,
    task_id: 1,
    title: "API 実装",
    description: "",
    priority: "normal",
    planned_start_date: "2026-06-01",
    planned_end_date: "2026-06-10",
    actual_start_date: "2026-06-01",
    actual_end_date: null,
    progress: 40,
    sort_order: 0,
    attachment_count: 0,
    comment_count: 0,
    created_at: "2026-06-01T00:00:00Z",
    updated_at: "2026-06-01T00:00:00Z",
    attachments: [],
    comments: [],
  };

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    vi.spyOn(api, "listFiles").mockResolvedValue([]);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
  });

  it("sets progress to 100% when saving with actual_end_date filled", async () => {
    const updateSpy = vi
      .spyOn(api, "updateWorkItem")
      .mockResolvedValue({ ...baseItem, actual_end_date: "2026-06-08", progress: 100 });
    const onUpdated = vi.fn().mockResolvedValue(undefined);

    await act(async () => {
      root.render(
        <WorkItemModal item={baseItem} onClose={vi.fn()} onUpdated={onUpdated} />,
      );
      await Promise.resolve();
    });

    const dateInputs = container.querySelectorAll<HTMLInputElement>('input[type="date"]');
    // 4th date input is 実績終了日
    const actualEndInput = dateInputs[3];
    expect(actualEndInput).toBeDefined();

    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(actualEndInput, "2026-06-08");
      actualEndInput.dispatchEvent(new Event("input", { bubbles: true }));
      actualEndInput.dispatchEvent(new Event("change", { bubbles: true }));
    });

    const form = container.querySelector("form");
    expect(form).not.toBeNull();

    await act(async () => {
      form!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await Promise.resolve();
    });

    expect(updateSpy).toHaveBeenCalledWith(
      10,
      expect.objectContaining({
        actual_end_date: "2026-06-08",
        progress: 100,
      }),
    );
    const progressInput = container.querySelector<HTMLInputElement>("#work-item-progress-input");
    expect(progressInput?.value).toBe("100");
  });

  it("displays work item attachments in descending upload timestamp order in JST", async () => {
    const itemWithAttachment: WorkItemDetail = {
      ...baseItem,
      attachment_count: 2,
      attachments: [
        {
          id: 501,
          work_item_id: 10,
          file_id: 99,
          display_filename: "older_wi_spec.pdf",
          description: "",
          sha256_hash: "a".repeat(64),
          content_type: "application/pdf",
          file_size: 2048,
          deduplicated: false,
          created_at: "2026-06-02T00:30:00Z",
          updated_at: "2026-06-02T00:30:00Z",
        },
        {
          id: 502,
          work_item_id: 10,
          file_id: 100,
          display_filename: "newer_wi_spec.pdf",
          description: "",
          sha256_hash: "d".repeat(64),
          content_type: "application/pdf",
          file_size: 4096,
          deduplicated: false,
          created_at: "2026-06-03T03:45:00Z",
          updated_at: "2026-06-03T03:45:00Z",
        },
      ],
    };

    await act(async () => {
      root.render(
        <WorkItemModal item={itemWithAttachment} onClose={vi.fn()} onUpdated={vi.fn()} />,
      );
      await Promise.resolve();
    });

    const text = container.textContent ?? "";
    expect(text).toContain("2026/06/02 09:30:00");
    expect(text).toContain("2026/06/03 12:45:00");
    expect(text.indexOf("newer_wi_spec.pdf")).toBeLessThan(text.indexOf("older_wi_spec.pdf"));
  });

  it("opens folder-aware file picker dialog and links a selected file to the work item", async () => {
    const folders = [
      {
        id: 1,
        parent_id: null,
        name: "設計書",
        created_at: "2026-06-01T00:00:00Z",
        updated_at: "2026-06-01T00:00:00Z",
      },
    ];
    const storedFiles = [
      {
        id: 77,
        folder_id: 1,
        sha256_hash: "f".repeat(64),
        original_filename: "api-spec.pdf",
        description: "API 仕様書",
        content_type: "application/pdf",
        file_size: 4096,
        reference_count: 1,
        created_at: "2026-06-01T00:00:00Z",
      },
    ];
    vi.spyOn(api, "listFiles").mockResolvedValue(storedFiles);
    vi.spyOn(api, "listFileFolders").mockResolvedValue(folders);
    const linkSpy = vi.spyOn(api, "linkExistingFile").mockResolvedValue({
      id: 601,
      work_item_id: 10,
      file_id: 77,
      display_filename: "api-spec.pdf",
      description: "",
      sha256_hash: "f".repeat(64),
      content_type: "application/pdf",
      file_size: 4096,
      deduplicated: true,
      created_at: "2026-06-04T00:00:00Z",
      updated_at: "2026-06-04T00:00:00Z",
    });
    const onUpdated = vi.fn().mockResolvedValue(undefined);

    await act(async () => {
      root.render(
        <WorkItemModal item={baseItem} onClose={vi.fn()} onUpdated={onUpdated} />,
      );
      await Promise.resolve();
    });

    // Open dedicated "既存ファイルをリンク" dialog first
    const openLinkDialogBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "既存ファイルをリンク",
    )!;
    act(() => {
      openLinkDialogBtn.click();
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
    expect(listSection).not.toBeNull();

    // Navigate into "設計書" folder
    const folderBtn = Array.from(listSection.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("設計書"),
    )!;
    act(() => {
      folderBtn.click();
    });

    // Double-click "api-spec.pdf"
    const fileBtn = Array.from(listSection.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("api-spec.pdf"),
    )!;
    act(() => {
      fileBtn.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    });

    expect(linkDialog.textContent).toContain("api-spec.pdf");
    expect(linkDialog.textContent).toContain("設計書");

    // Submit the link dialog form
    await act(async () => {
      linkDialog
        .querySelector("form")!
        .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(linkSpy).toHaveBeenCalledWith(10, { file_id: 77, description: "" });
    expect(onUpdated).toHaveBeenCalled();
  });
});
