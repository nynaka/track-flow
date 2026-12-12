import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "../../src/frontend/node_modules/react-router-dom";
import { api } from "../../src/frontend/src/api/client";
import { TaskListPage } from "../../src/frontend/src/pages/TaskListPage";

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

describe("TaskListPage WBS memo banner", () => {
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

  it("shows only header button when banner is empty, opens dialog with split support & close button only, and renders banner after saving", async () => {
    vi.spyOn(api, "listTasks").mockResolvedValue([]);
    vi.spyOn(api, "getWbsBanner").mockResolvedValue({ content: "", updated_at: null });
    const updateSpy = vi.spyOn(api, "updateWbsBanner").mockResolvedValue({
      content: "**今週の備忘録**\n- デプロイ確認",
      updated_at: "2026-12-12T12:00:00Z",
    });

    await act(async () => {
      root.render(
        <MemoryRouter>
          <TaskListPage />
        </MemoryRouter>,
      );
      await Promise.resolve();
      await Promise.resolve();
    });

    // Banner region is hidden when empty; header button is visible
    expect(container.querySelector('[role="region"][aria-label="メモバナー"]')).toBeNull();
    const addBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "メモバナーを追加",
    );
    expect(addBtn).toBeDefined();

    // Open dialog
    act(() => {
      addBtn!.click();
    });
    const dialog = container.querySelector<HTMLElement>(
      '[role="dialog"][aria-label="メモバナーを追加"]',
    );
    expect(dialog).not.toBeNull();

    // Default write tab (textarea visible), supports split toggle
    expect(dialog!.querySelector("textarea")).not.toBeNull();
    const splitBtn = Array.from(dialog!.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "分割",
    );
    expect(splitBtn).toBeDefined();
    act(() => {
      splitBtn!.click();
    });
    expect(dialog!.querySelector("textarea")).not.toBeNull();

    // Backdrop click does NOT close dialog
    act(() => {
      dialog!.click();
    });
    expect(container.querySelector('[role="dialog"][aria-label="メモバナーを追加"]')).not.toBeNull();

    // "×" button closes dialog
    act(() => {
      dialog!.querySelector<HTMLButtonElement>('button[aria-label="閉じる"]')!.click();
    });
    expect(container.querySelector('[role="dialog"][aria-label="メモバナーを追加"]')).toBeNull();

    // Re-open, enter markdown, and submit
    act(() => {
      addBtn!.click();
    });
    const reopenDialog = container.querySelector<HTMLElement>(
      '[role="dialog"][aria-label="メモバナーを追加"]',
    )!;
    act(() => {
      setTextareaValue(
        reopenDialog.querySelector<HTMLTextAreaElement>("textarea")!,
        "**今週の備忘録**\n- デプロイ確認",
      );
    });

    await act(async () => {
      reopenDialog
        .querySelector("form")!
        .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(updateSpy).toHaveBeenCalledWith("**今週の備忘録**\n- デプロイ確認");
    const banner = container.querySelector<HTMLElement>('[role="region"][aria-label="メモバナー"]');
    expect(banner).not.toBeNull();
    expect(banner!.textContent).toContain("今週の備忘録");
    expect(banner!.textContent).toContain("デプロイ確認");
  });

  it("supports collapsing/expanding and clearing an existing banner via edit dialog", async () => {
    vi.spyOn(api, "listTasks").mockResolvedValue([]);
    vi.spyOn(api, "getWbsBanner").mockResolvedValue({
      content: "既存の備忘録メモ",
      updated_at: "2026-12-12T10:00:00Z",
    });
    const updateSpy = vi.spyOn(api, "updateWbsBanner").mockResolvedValue({
      content: "",
      updated_at: "2026-12-12T12:30:00Z",
    });

    await act(async () => {
      root.render(
        <MemoryRouter>
          <TaskListPage />
        </MemoryRouter>,
      );
      await Promise.resolve();
      await Promise.resolve();
    });

    const banner = container.querySelector<HTMLElement>('[role="region"][aria-label="メモバナー"]')!;
    expect(banner).not.toBeNull();
    expect(banner.textContent).toContain("既存の備忘録メモ");

    // Collapse & expand
    act(() => {
      banner.querySelector<HTMLButtonElement>('button[aria-label="メモバナーを折りたたむ"]')!.click();
    });
    expect(banner.textContent).not.toContain("既存の備忘録メモ");
    act(() => {
      banner.querySelector<HTMLButtonElement>('button[aria-label="メモバナーを展開"]')!.click();
    });
    expect(banner.textContent).toContain("既存の備忘録メモ");

    // Edit and clear
    const editBtn = Array.from(banner.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "編集",
    )!;
    act(() => {
      editBtn.click();
    });

    const editDialog = container.querySelector<HTMLElement>(
      '[role="dialog"][aria-label="メモバナーを編集"]',
    )!;
    expect(editDialog).not.toBeNull();
    const textarea = editDialog.querySelector<HTMLTextAreaElement>("textarea")!;
    expect(textarea.value).toBe("既存の備忘録メモ");

    act(() => {
      setTextareaValue(textarea, "");
    });
    await act(async () => {
      editDialog
        .querySelector("form")!
        .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(updateSpy).toHaveBeenCalledWith("");
    expect(container.querySelector('[role="region"][aria-label="メモバナー"]')).toBeNull();
  });
});
