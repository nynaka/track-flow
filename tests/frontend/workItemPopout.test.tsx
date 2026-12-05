// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WorkItemModal } from "../../src/frontend/src/components/WorkItemModal";
import type { WorkItemDetail } from "../../src/frontend/src/types/api";
import {
  buildWorkItemPopoutUrl,
  openWorkItemPopout,
} from "../../src/frontend/src/utils/workItemPopout";

vi.mock("../../src/frontend/src/api/client", () => ({
  api: {
    listFiles: vi.fn().mockResolvedValue([]),
    updateWorkItem: vi.fn(),
    getFileDownloadUrl: vi.fn((id: number) => `/api/v1/files/${id}/download`),
  },
  ApiError: class ApiError extends Error {},
}));

const sampleItem: WorkItemDetail = {
  id: 77,
  task_id: 12,
  title: "API 設計レビュー",
  description: "## 確認項目\n- ステータスコード",
  priority: "high",
  planned_start_date: "2026-04-01",
  planned_end_date: "2026-04-03",
  actual_start_date: null,
  actual_end_date: null,
  progress: 40,
  sort_order: 1,
  created_at: "2026-04-01T00:00:00Z",
  updated_at: "2026-04-01T00:00:00Z",
  attachments: [],
  comments: [],
};

describe("workItemPopout utility", () => {
  it("builds popout URL for a work item", () => {
    expect(buildWorkItemPopoutUrl(77)).toBe("/work-items/77/popout");
  });

  it("opens a named popup window via window.open", () => {
    const mockPopup = { focus: vi.fn() } as unknown as Window;
    const openSpy = vi.spyOn(window, "open").mockReturnValue(mockPopup);

    const opened = openWorkItemPopout(77);
    expect(opened).toBe(true);
    expect(openSpy).toHaveBeenCalledWith(
      "/work-items/77/popout",
      "trackflow-work-item-77",
      expect.stringContaining("popup=yes"),
    );
    expect(mockPopup.focus).toHaveBeenCalledTimes(1);

    openSpy.mockRestore();
  });
});

describe("WorkItemModal popout integration", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
      true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    vi.clearAllMocks();
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it("renders a popout button in modal variant and opens the popup window", async () => {
    const mockPopup = { focus: vi.fn() } as unknown as Window;
    const openSpy = vi.spyOn(window, "open").mockReturnValue(mockPopup);
    const onClose = vi.fn();

    await act(async () => {
      root.render(
        <WorkItemModal item={sampleItem} onClose={onClose} onUpdated={vi.fn()} />,
      );
    });

    const popoutBtn = Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find(
      (btn) => btn.textContent?.includes("別ウィンドウ"),
    );
    expect(popoutBtn).toBeDefined();

    act(() => {
      popoutBtn!.click();
    });

    expect(openSpy).toHaveBeenCalledWith(
      "/work-items/77/popout",
      "trackflow-work-item-77",
      expect.stringContaining("popup=yes"),
    );
    expect(onClose).toHaveBeenCalledTimes(1);

    openSpy.mockRestore();
  });

  it("renders without modal dialog wrapper in page variant", async () => {
    await act(async () => {
      root.render(
        <WorkItemModal
          variant="page"
          item={sampleItem}
          onClose={vi.fn()}
          onUpdated={vi.fn()}
        />,
      );
    });

    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(container.textContent).toContain("API 設計レビュー");
    const taskLink = container.querySelector<HTMLAnchorElement>('a[href="/tasks/12"]');
    expect(taskLink).not.toBeNull();
  });
});
