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

const initialFolders: FileFolder[] = [
  { id: 1, parent_id: null, name: "Archive", created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z" },
  { id: 2, parent_id: null, name: "Specs", created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z" },
  { id: 3, parent_id: 2, name: "API", created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z" },
];

const initialFiles: StoredFile[] = [
  {
    id: 10,
    folder_id: null,
    sha256_hash: "a".repeat(64),
    original_filename: "orphan.txt",
    description: "",
    content_type: "text/plain",
    file_size: 128,
    reference_count: 0,
    created_at: "2026-12-01T00:00:00Z",
  },
  {
    id: 11,
    folder_id: 2,
    sha256_hash: "b".repeat(64),
    original_filename: "design.pdf",
    description: "設計書",
    content_type: "application/pdf",
    file_size: 2048,
    reference_count: 2,
    created_at: "2026-12-01T00:00:00Z",
  },
];

async function flush() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

describe("FilesPage folder hierarchy, drag-and-drop, and trash drop", () => {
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

  async function renderFilesPage(
    folders: FileFolder[] = initialFolders,
    files: StoredFile[] = initialFiles,
  ) {
    vi.spyOn(api, "listFileFolders").mockResolvedValue(folders.map((f) => ({ ...f })));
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

  it("removes bulk orphan cleanup button while keeping orphans_only filter checkbox", async () => {
    await renderFilesPage();

    expect(container.textContent).not.toContain("未使用ファイルをゴミ箱へ移動");
    expect(container.textContent).toContain("未参照ファイルのみ表示");

    const listSpy = vi.spyOn(api, "listFiles").mockResolvedValue([initialFiles[0]]);
    const checkbox = Array.from(container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')).find(
      (el) => el.parentElement?.textContent?.includes("未参照ファイルのみ表示"),
    );
    expect(checkbox).toBeTruthy();

    await act(async () => {
      checkbox!.click();
    });
    await flush();

    expect(listSpy).toHaveBeenCalledWith({
      q: undefined,
      content_type: undefined,
      orphans_only: true,
    });
  });

  it("moves a file into a folder and back to root via drag-and-drop", async () => {
    await renderFilesPage();
    const updateFileSpy = vi.spyOn(api, "updateFile").mockResolvedValue({
      ...initialFiles[0],
      folder_id: 1,
      references: [],
    });

    const fileRow = container.querySelector<HTMLElement>('[data-file-id="10"]');
    const archiveFolder = container.querySelector<HTMLElement>('[data-folder-id="1"]');
    expect(fileRow).not.toBeNull();
    expect(archiveFolder).not.toBeNull();

    const dt1 = createDragEvent("dragstart").dataTransfer!;
    await act(async () => {
      fileRow!.dispatchEvent(createDragEvent("dragstart", dt1));
      archiveFolder!.dispatchEvent(createDragEvent("dragover", dt1));
      archiveFolder!.dispatchEvent(createDragEvent("drop", dt1));
      fileRow!.dispatchEvent(createDragEvent("dragend", dt1));
    });
    await flush();
    expect(updateFileSpy).toHaveBeenCalledWith(10, { folder_id: 1 });

    // Move design.pdf (in folder 2) to root drop zone
    const fileRow2 = container.querySelector<HTMLElement>('[data-file-id="11"]');
    const rootZone = container.querySelector<HTMLElement>('[data-drop-root="true"]');
    expect(fileRow2).not.toBeNull();
    expect(rootZone).not.toBeNull();

    const dt2 = createDragEvent("dragstart").dataTransfer!;
    await act(async () => {
      fileRow2!.dispatchEvent(createDragEvent("dragstart", dt2));
      rootZone!.dispatchEvent(createDragEvent("dragover", dt2));
      rootZone!.dispatchEvent(createDragEvent("drop", dt2));
      fileRow2!.dispatchEvent(createDragEvent("dragend", dt2));
    });
    await flush();
    expect(updateFileSpy).toHaveBeenCalledWith(11, { folder_id: null });
  });

  it("moves a folder into another folder and blocks circular drops into descendants", async () => {
    await renderFilesPage();
    const updateFolderSpy = vi
      .spyOn(api, "updateFileFolder")
      .mockResolvedValue({ ...initialFolders[2], parent_id: 1 });

    const specsFolder = container.querySelector<HTMLElement>('[data-folder-id="2"]');
    const apiFolder = container.querySelector<HTMLElement>('[data-folder-id="3"]');
    const archiveFolder = container.querySelector<HTMLElement>('[data-folder-id="1"]');
    expect(specsFolder).not.toBeNull();
    expect(apiFolder).not.toBeNull();
    expect(archiveFolder).not.toBeNull();

    // Circular drop: Specs (2) into its child API (3) -> blocked
    const dt1 = createDragEvent("dragstart").dataTransfer!;
    await act(async () => {
      specsFolder!.dispatchEvent(createDragEvent("dragstart", dt1));
      apiFolder!.dispatchEvent(createDragEvent("dragover", dt1));
      apiFolder!.dispatchEvent(createDragEvent("drop", dt1));
      specsFolder!.dispatchEvent(createDragEvent("dragend", dt1));
    });
    await flush();
    expect(updateFolderSpy).not.toHaveBeenCalled();

    // Valid drop: API (3) into Archive (1)
    const dt2 = createDragEvent("dragstart").dataTransfer!;
    await act(async () => {
      apiFolder!.dispatchEvent(createDragEvent("dragstart", dt2));
      archiveFolder!.dispatchEvent(createDragEvent("dragover", dt2));
      archiveFolder!.dispatchEvent(createDragEvent("drop", dt2));
      apiFolder!.dispatchEvent(createDragEvent("dragend", dt2));
    });
    await flush();
    expect(updateFolderSpy).toHaveBeenCalledWith(3, { parent_id: 1 });
  });

  it("moves unreferenced file and folder to trash via drag-and-drop and guards referenced files", async () => {
    await renderFilesPage();
    const deleteFileSpy = vi.spyOn(api, "deleteFile").mockResolvedValue(undefined);
    const deleteFolderSpy = vi.spyOn(api, "deleteFileFolder").mockResolvedValue(undefined);

    const trashTab = container.querySelector<HTMLElement>('[data-drop-trash="true"]');
    const sidebarTrash = container.querySelector<HTMLElement>('[data-drop-trash="sidebar"]');
    const orphanFile = container.querySelector<HTMLElement>('[data-file-id="10"]');

    expect(trashTab).not.toBeNull();
    expect(sidebarTrash).not.toBeNull();
    expect(orphanFile).not.toBeNull();

    // Drop unreferenced file onto Trash tab -> moves to trash
    const dt1 = createDragEvent("dragstart").dataTransfer!;
    await act(async () => {
      orphanFile!.dispatchEvent(createDragEvent("dragstart", dt1));
      trashTab!.dispatchEvent(createDragEvent("dragover", dt1));
      trashTab!.dispatchEvent(createDragEvent("drop", dt1));
      orphanFile!.dispatchEvent(createDragEvent("dragend", dt1));
    });
    await flush();
    expect(deleteFileSpy).toHaveBeenCalledWith(10, false);

    // Drop empty folder onto sidebar Trash drop zone -> moves folder to trash
    const archiveFolder = container.querySelector<HTMLElement>('[data-folder-id="1"]');
    expect(archiveFolder).not.toBeNull();
    const dt2 = createDragEvent("dragstart").dataTransfer!;
    await act(async () => {
      archiveFolder!.dispatchEvent(createDragEvent("dragstart", dt2));
      sidebarTrash!.dispatchEvent(createDragEvent("dragover", dt2));
      sidebarTrash!.dispatchEvent(createDragEvent("drop", dt2));
      archiveFolder!.dispatchEvent(createDragEvent("dragend", dt2));
    });
    await flush();
    expect(deleteFolderSpy).toHaveBeenCalledWith(1, false);

    // Drop referenced file onto Trash tab -> opens force confirmation modal instead of silent delete
    const referencedFile = container.querySelector<HTMLElement>('[data-file-id="11"]');
    expect(referencedFile).not.toBeNull();
    const dt3 = createDragEvent("dragstart").dataTransfer!;
    await act(async () => {
      referencedFile!.dispatchEvent(createDragEvent("dragstart", dt3));
      trashTab!.dispatchEvent(createDragEvent("dragover", dt3));
      trashTab!.dispatchEvent(createDragEvent("drop", dt3));
      referencedFile!.dispatchEvent(createDragEvent("dragend", dt3));
    });
    await flush();
    expect(deleteFileSpy).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain("参照中ファイルの削除確認");
  });
});
