import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "../../src/frontend/node_modules/react-router-dom";
import { api } from "../../src/frontend/src/api/client";
import { FilesPage } from "../../src/frontend/src/pages/FilesPage";
import type { FileFolder, StoredFile } from "../../src/frontend/src/types/api";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

function createDragEvent(type: string, dataTransfer?: DataTransfer): Event {
  const ev = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(ev, "dataTransfer", {
    value:
      dataTransfer ??
      ({
        data: {} as Record<string, string>,
        effectAllowed: "move",
        dropEffect: "move",
        setData(k: string, v: string) {
          this.data[k] = v;
        },
        getData(k: string) {
          return this.data[k] ?? "";
        },
      } as unknown as DataTransfer),
  });
  return ev;
}

function setSelectValue(select: HTMLSelectElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set;
  setter?.call(select, value);
  select.dispatchEvent(new Event("change", { bubbles: true }));
}

const initialFolders: FileFolder[] = [
  { id: 1, parent_id: null, name: "Archive", created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z" },
  { id: 2, parent_id: null, name: "Specs", created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z" },
];

const initialFiles: StoredFile[] = [
  {
    id: 10,
    folder_id: null,
    sha256_hash: "a".repeat(64),
    original_filename: "a.txt",
    description: "",
    content_type: "text/plain",
    file_size: 128,
    reference_count: 0,
    created_at: "2026-12-01T00:00:00Z",
  },
  {
    id: 11,
    folder_id: null,
    sha256_hash: "b".repeat(64),
    original_filename: "b.pdf",
    description: "",
    content_type: "application/pdf",
    file_size: 2048,
    reference_count: 1,
    created_at: "2026-12-01T01:00:00Z",
  },
  {
    id: 12,
    folder_id: 1,
    sha256_hash: "c".repeat(64),
    original_filename: "already-archived.txt",
    description: "",
    content_type: "text/plain",
    file_size: 256,
    reference_count: 0,
    created_at: "2026-12-01T02:00:00Z",
  },
];

async function flush() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

describe("FilesPage bulk file move with checkboxes and context menu", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    vi.restoreAllMocks();
    vi.spyOn(api, "listTrashedFiles").mockResolvedValue([]);
    vi.spyOn(api, "listTrashedFileFolders").mockResolvedValue([]);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  async function renderFilesPage(files: StoredFile[] = initialFiles) {
    vi.spyOn(api, "listFileFolders").mockResolvedValue(initialFolders.map((f) => ({ ...f })));
    vi.spyOn(api, "listFiles").mockResolvedValue(files.map((f) => ({ ...f })));
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/files"]}>
          <FilesPage />
        </MemoryRouter>,
      );
    });
    await flush();
    await flush();
  }

  it("does not render a selection banner bar and moves multiple checked files via right-click context menu", async () => {
    await renderFilesPage();

    const updateSpy = vi.spyOn(api, "updateFile").mockImplementation(async (id, payload) => {
      const target = initialFiles.find((f) => f.id === id)!;
      return {
        ...target,
        folder_id: payload.folder_id ?? null,
        references: [],
      };
    });

    // Select all 3 files using select-all checkbox
    const selectAllCheckbox = container.querySelector<HTMLInputElement>(
      'input[type="checkbox"][aria-label="表示中のファイルをすべて選択"]',
    );
    expect(selectAllCheckbox).not.toBeNull();

    act(() => {
      selectAllCheckbox!.click();
    });

    // No "N 件のファイルを選択中" banner block is rendered
    expect(container.textContent).not.toContain("件のファイルを選択中");
    expect(container.querySelector('[aria-label="選択ファイルの一括操作"]')).toBeNull();

    // Right-click one of the selected file rows to open context menu
    const rowA = container.querySelector<HTMLElement>('tr[data-file-id="10"]')!;
    act(() => {
      rowA.dispatchEvent(
        new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 120, clientY: 160 }),
      );
    });

    const menu = container.querySelector<HTMLElement>('[role="menu"]');
    expect(menu).not.toBeNull();
    const moveMenuItem = Array.from(menu!.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')).find(
      (b) => b.textContent?.includes("フォルダへ移動"),
    );
    expect(moveMenuItem).toBeDefined();
    expect(moveMenuItem!.textContent).toContain("3 件");

    // Click "フォルダへ移動" -> opens folder selection dialog
    act(() => {
      moveMenuItem!.click();
    });

    const moveDialog = container.querySelector<HTMLElement>(
      '[role="dialog"][aria-label="フォルダへ移動"]',
    );
    expect(moveDialog).not.toBeNull();

    const destSelect = moveDialog!.querySelector<HTMLSelectElement>(
      'select[aria-label="移動先フォルダ"]',
    )!;
    act(() => {
      setSelectValue(destSelect, "1");
    });

    await act(async () => {
      moveDialog!
        .querySelector("form")!
        .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await Promise.resolve();
    });
    await flush();

    // Only a.txt (10) and b.pdf (11) should be updated; already-archived.txt (12) is already in folder 1
    expect(updateSpy).toHaveBeenCalledTimes(2);
    expect(updateSpy).toHaveBeenCalledWith(10, { folder_id: 1 });
    expect(updateSpy).toHaveBeenCalledWith(11, { folder_id: 1 });
    expect(container.querySelector('[role="status"]')?.textContent).toContain("2 件のファイル");
    expect(container.querySelector('[role="dialog"][aria-label="フォルダへ移動"]')).toBeNull();
  });

  it("targets only the right-clicked file when it is not in the current checkbox selection", async () => {
    await renderFilesPage();

    const updateSpy = vi.spyOn(api, "updateFile").mockImplementation(async (id, payload) => {
      const target = initialFiles.find((f) => f.id === id)!;
      return {
        ...target,
        folder_id: payload.folder_id ?? null,
        references: [],
      };
    });

    // Check only a.txt (10), then right-click unchecked b.pdf (11)
    act(() => {
      container
        .querySelector<HTMLInputElement>('input[type="checkbox"][aria-label="a.txt を選択"]')!
        .click();
    });

    const rowB = container.querySelector<HTMLElement>('tr[data-file-id="11"]')!;
    act(() => {
      rowB.dispatchEvent(
        new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 100, clientY: 200 }),
      );
    });

    const menu = container.querySelector<HTMLElement>('[role="menu"]')!;
    const moveMenuItem = Array.from(menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')).find(
      (b) => b.textContent?.includes("フォルダへ移動"),
    )!;
    act(() => {
      moveMenuItem.click();
    });

    const moveDialog = container.querySelector<HTMLElement>(
      '[role="dialog"][aria-label="フォルダへ移動"]',
    )!;
    expect(moveDialog.textContent).toContain("b.pdf");
    act(() => {
      setSelectValue(
        moveDialog.querySelector<HTMLSelectElement>('select[aria-label="移動先フォルダ"]')!,
        "2",
      );
    });

    await act(async () => {
      moveDialog
        .querySelector("form")!
        .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      await Promise.resolve();
    });
    await flush();

    expect(updateSpy).toHaveBeenCalledTimes(1);
    expect(updateSpy).toHaveBeenCalledWith(11, { folder_id: 2 });
  });

  it("moves all selected files together when dragging one of the selected files onto a folder", async () => {
    await renderFilesPage();

    const updateSpy = vi.spyOn(api, "updateFile").mockImplementation(async (id, payload) => {
      const target = initialFiles.find((f) => f.id === id)!;
      return {
        ...target,
        folder_id: payload.folder_id ?? null,
        references: [],
      };
    });

    // Select a.txt (10) and b.pdf (11)
    act(() => {
      container
        .querySelector<HTMLInputElement>('input[type="checkbox"][aria-label="a.txt を選択"]')!
        .click();
      container
        .querySelector<HTMLInputElement>('input[type="checkbox"][aria-label="b.pdf を選択"]')!
        .click();
    });

    const rowA = container.querySelector<HTMLElement>('tr[data-file-id="10"]')!;
    const specsFolderNode = container.querySelector<HTMLElement>('div[data-folder-id="2"]')!;
    const dt = createDragEvent("dragstart").dataTransfer!;

    act(() => {
      rowA.dispatchEvent(createDragEvent("dragstart", dt));
    });
    act(() => {
      specsFolderNode.dispatchEvent(createDragEvent("dragover", dt));
    });
    await act(async () => {
      specsFolderNode.dispatchEvent(createDragEvent("drop", dt));
      await Promise.resolve();
    });
    await flush();

    expect(updateSpy).toHaveBeenCalledTimes(2);
    expect(updateSpy).toHaveBeenCalledWith(10, { folder_id: 2 });
    expect(updateSpy).toHaveBeenCalledWith(11, { folder_id: 2 });
    expect(container.querySelector('[role="status"]')?.textContent).toContain("2 件のファイル");
  });

  it("moves multiple unreferenced selected files to trash via right-click context menu", async () => {
    await renderFilesPage();

    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
    const deleteSpy = vi.spyOn(api, "deleteFile").mockResolvedValue({
      deleted_file_id: 10,
      unlinked_work_item_attachments: 0,
      unlinked_task_attachments: 0,
      trashed: true,
    });

    // Select unreferenced files: a.txt (10) and already-archived.txt (12)
    act(() => {
      container
        .querySelector<HTMLInputElement>('input[type="checkbox"][aria-label="a.txt を選択"]')!
        .click();
      container
        .querySelector<HTMLInputElement>(
          'input[type="checkbox"][aria-label="already-archived.txt を選択"]',
        )!
        .click();
    });

    const rowA = container.querySelector<HTMLElement>('tr[data-file-id="10"]')!;
    act(() => {
      rowA.dispatchEvent(
        new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 120, clientY: 160 }),
      );
    });

    const menu = container.querySelector<HTMLElement>('[role="menu"]')!;
    const trashMenuItem = Array.from(menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')).find(
      (b) => b.textContent?.includes("ゴミ箱へ移動"),
    );
    expect(trashMenuItem).toBeDefined();
    expect(trashMenuItem!.textContent).toContain("2 件");

    await act(async () => {
      trashMenuItem!.click();
      await Promise.resolve();
    });
    await flush();

    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(deleteSpy).toHaveBeenCalledTimes(2);
    expect(deleteSpy).toHaveBeenCalledWith(10, false);
    expect(deleteSpy).toHaveBeenCalledWith(12, false);
    expect(container.querySelector('[role="status"]')?.textContent).toContain("2 件のファイル");
  });

  it("guards referenced files with confirmation modal when moving multiple selected files to trash", async () => {
    await renderFilesPage();

    const deleteSpy = vi.spyOn(api, "deleteFile").mockResolvedValue({
      deleted_file_id: 11,
      unlinked_work_item_attachments: 1,
      unlinked_task_attachments: 0,
      trashed: true,
    });

    // Select a.txt (10, unreferenced) and b.pdf (11, reference_count: 1)
    act(() => {
      container
        .querySelector<HTMLInputElement>('input[type="checkbox"][aria-label="a.txt を選択"]')!
        .click();
      container
        .querySelector<HTMLInputElement>('input[type="checkbox"][aria-label="b.pdf を選択"]')!
        .click();
    });

    const rowB = container.querySelector<HTMLElement>('tr[data-file-id="11"]')!;
    act(() => {
      rowB.dispatchEvent(
        new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 120, clientY: 160 }),
      );
    });

    const menu = container.querySelector<HTMLElement>('[role="menu"]')!;
    const trashMenuItem = Array.from(menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')).find(
      (b) => b.textContent?.includes("ゴミ箱へ移動"),
    )!;

    await act(async () => {
      trashMenuItem.click();
      await Promise.resolve();
    });

    // Force confirmation dialog should appear and deleteFile should not have been called yet
    expect(deleteSpy).not.toHaveBeenCalled();
    const forceDialog = container.querySelector<HTMLElement>('[role="dialog"]');
    expect(forceDialog).not.toBeNull();
    expect(forceDialog!.textContent).toContain("1 件");

    const confirmBtn = Array.from(forceDialog!.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("リンク解除してゴミ箱へ移動"),
    )!;
    await act(async () => {
      confirmBtn.click();
      await Promise.resolve();
    });
    await flush();

    expect(deleteSpy).toHaveBeenCalledTimes(2);
    expect(deleteSpy).toHaveBeenCalledWith(10, false);
    expect(deleteSpy).toHaveBeenCalledWith(11, true);
    expect(container.querySelector('[role="status"]')?.textContent).toContain("2 件のファイル");
  });
});
