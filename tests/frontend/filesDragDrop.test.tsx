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
    expect(container.textContent).toContain("未参照ファイル");

    const listSpy = vi.spyOn(api, "listFiles").mockResolvedValue([initialFiles[0]]);
    const checkbox = Array.from(container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')).find(
      (el) => el.parentElement?.textContent?.trim() === "未参照ファイル",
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
      unassigned_only: false,
    });
  });

  it("filters unassigned files via checkbox and resets selected folder scope to all", async () => {
    await renderFilesPage();

    expect(container.textContent).toContain("フォルダ未割当てファイル");

    // First select a specific folder ("Specs", id=2)
    const specsButton = Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find(
      (btn) => btn.textContent?.includes("Specs"),
    );
    expect(specsButton).toBeTruthy();
    await act(async () => {
      specsButton!.click();
    });
    await flush();

    const listSpy = vi.spyOn(api, "listFiles").mockResolvedValue([initialFiles[0]]);
    const checkbox = Array.from(
      container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'),
    ).find((el) => el.parentElement?.textContent?.trim() === "フォルダ未割当てファイル");
    expect(checkbox).toBeTruthy();

    await act(async () => {
      checkbox!.click();
    });
    await flush();

    expect(listSpy).toHaveBeenCalledWith({
      q: undefined,
      content_type: undefined,
      orphans_only: false,
      unassigned_only: true,
    });
    // Unassigned file (orphan.txt) should be visible because scope was reset from folder 2 to "all"
    expect(container.querySelector('[data-file-id="10"]')).not.toBeNull();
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

  it("opens upload modal from button right of New Folder and uploads file with description and folder", async () => {
    await renderFilesPage();

    const buttons = Array.from(container.querySelectorAll<HTMLButtonElement>("button"));
    const newFolderIdx = buttons.findIndex((b) => b.textContent?.includes("新規フォルダ"));
    const uploadBtnIdx = buttons.findIndex((b) => b.textContent?.includes("ファイルアップロード"));
    expect(newFolderIdx).toBeGreaterThanOrEqual(0);
    expect(uploadBtnIdx).toBe(newFolderIdx + 1);

    await act(async () => {
      buttons[uploadBtnIdx].click();
    });
    await flush();

    const dialog = container.querySelector<HTMLElement>('[role="dialog"][aria-label="ファイルアップロード"]');
    expect(dialog).not.toBeNull();

    const uploadSpy = vi.spyOn(api, "uploadFile").mockResolvedValue({
      id: 99,
      folder_id: 2,
      sha256_hash: "c".repeat(64),
      original_filename: "report.pdf",
      description: "月次レポート",
      content_type: "application/pdf",
      file_size: 512,
      reference_count: 0,
      created_at: "2026-12-07T00:00:00Z",
      ancestors: [{ id: 2, name: "Specs" }],
      references: [],
      deduplicated: false,
    });

    const fileInput = dialog!.querySelector<HTMLInputElement>('input[type="file"]');
    const folderSelect = dialog!.querySelector<HTMLSelectElement>('select[aria-label="関連付けるフォルダ"]');
    const descTextarea = dialog!.querySelector<HTMLTextAreaElement>("textarea");
    expect(fileInput).not.toBeNull();
    expect(folderSelect).not.toBeNull();
    expect(descTextarea).not.toBeNull();

    const mockFile = new File(["pdf-content"], "report.pdf", { type: "application/pdf" });
    await act(async () => {
      Object.defineProperty(fileInput!, "files", { value: [mockFile], configurable: true });
      fileInput!.dispatchEvent(new Event("change", { bubbles: true }));
    });

    await act(async () => {
      const setSelectValue = Object.getOwnPropertyDescriptor(
        HTMLSelectElement.prototype,
        "value",
      )?.set;
      setSelectValue?.call(folderSelect!, "2");
      folderSelect!.dispatchEvent(new Event("change", { bubbles: true }));

      const setTextareaValue = Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        "value",
      )?.set;
      setTextareaValue?.call(descTextarea!, "月次レポート");
      descTextarea!.dispatchEvent(new Event("input", { bubbles: true }));
      descTextarea!.dispatchEvent(new Event("change", { bubbles: true }));
    });

    const form = dialog!.querySelector<HTMLFormElement>("form");
    expect(form).not.toBeNull();
    await act(async () => {
      form!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await flush();

    expect(uploadSpy).toHaveBeenCalledWith(mockFile, {
      description: "月次レポート",
      folder_id: 2,
    });
    expect(container.querySelector('[role="dialog"][aria-label="ファイルアップロード"]')).toBeNull();
  });

  it("paginates file search results with default 20 per page and supports [10,20,50,100,200,all]", async () => {
    const manyFiles: StoredFile[] = Array.from({ length: 25 }, (_, i) => ({
      id: 100 + i,
      folder_id: null,
      sha256_hash: String(i).padStart(64, "0"),
      original_filename: `file_${String(i + 1).padStart(2, "0")}.txt`,
      description: "",
      content_type: "text/plain",
      file_size: 100,
      reference_count: 0,
      created_at: "2026-12-01T00:00:00Z",
    }));

    await renderFilesPage([], manyFiles);

    const pageSizeSelect = container.querySelector<HTMLSelectElement>(
      'select[aria-label="1ページあたりの表示件数"]',
    );
    expect(pageSizeSelect).not.toBeNull();
    expect(pageSizeSelect!.value).toBe("20");
    expect(Array.from(pageSizeSelect!.options).map((o) => o.value)).toEqual([
      "10",
      "20",
      "50",
      "100",
      "200",
      "all",
    ]);

    // Default 20 items on page 1
    expect(container.querySelectorAll("tr[data-file-id]")).toHaveLength(20);
    expect(container.querySelector('[data-file-id="100"]')).not.toBeNull();
    expect(container.querySelector('[data-file-id="120"]')).toBeNull();
    const headers = Array.from(container.querySelectorAll("thead th")).map((th) =>
      th.textContent?.trim(),
    );
    expect(headers).toEqual([
      "",
      "ファイル名",
      "アップロード日時",
      "操作",
      "参照数",
      "MIME/サイズ",
      "SHA-256",
    ]);
    expect(container.querySelector('[data-file-id="100"]')?.textContent).toContain(
      "2026/12/01 09:00:00",
    );

    // Navigate to page 2 -> remaining 5 items
    const nextBtn = Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find(
      (b) => b.textContent?.trim() === "次へ",
    );
    expect(nextBtn).toBeTruthy();
    await act(async () => {
      nextBtn!.click();
    });
    await flush();

    expect(container.querySelectorAll("tr[data-file-id]")).toHaveLength(5);
    expect(container.querySelector('[data-file-id="120"]')).not.toBeNull();

    // Change page size to 10 -> resets to page 1 with 10 items
    const setSelectValue = Object.getOwnPropertyDescriptor(
      HTMLSelectElement.prototype,
      "value",
    )?.set;
    await act(async () => {
      setSelectValue?.call(pageSizeSelect!, "10");
      pageSizeSelect!.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await flush();

    expect(container.querySelectorAll("tr[data-file-id]")).toHaveLength(10);
    expect(container.querySelector('[data-file-id="100"]')).not.toBeNull();

    // Change page size to "all" -> displays all 25 items
    await act(async () => {
      setSelectValue?.call(pageSizeSelect!, "all");
      pageSizeSelect!.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await flush();

    expect(container.querySelectorAll("tr[data-file-id]")).toHaveLength(25);
  });

  it("resizes folder tree sidebar via keyboard/double-click and persists width in localStorage", async () => {
    window.localStorage.removeItem("track_flow_files_sidebar_width");
    vi.spyOn(api, "listFileFolders").mockResolvedValue([
      {
        id: 1,
        parent_id: null,
        name: "とても長い名前のプロジェクト設計ドキュメント格納用フォルダ",
        created_at: "2026-12-01T00:00:00Z",
        updated_at: "2026-12-01T00:00:00Z",
      },
    ]);
    vi.spyOn(api, "listFiles").mockResolvedValue([]);

    await act(async () => {
      root.render(
        <MemoryRouter>
          <FilesPage />
        </MemoryRouter>,
      );
    });
    await flush();

    const separator = container.querySelector<HTMLDivElement>(
      '[role="separator"][aria-label="フォルダツリーとファイル一覧の境界をリサイズ"]',
    );
    expect(separator).not.toBeNull();
    expect(separator!.getAttribute("aria-valuenow")).toBe("280");

    // Folder button has full name tooltip
    const folderBtn = container.querySelector<HTMLButtonElement>(
      'button[title="とても長い名前のプロジェクト設計ドキュメント格納用フォルダ"]',
    );
    expect(folderBtn).not.toBeNull();

    // ArrowRight widens sidebar by 20px and persists to localStorage
    await act(async () => {
      separator!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    });
    expect(separator!.getAttribute("aria-valuenow")).toBe("300");
    expect(window.localStorage.getItem("track_flow_files_sidebar_width")).toBe("300");

    // Double-click resets back to default width (280px)
    await act(async () => {
      separator!.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    });
    expect(separator!.getAttribute("aria-valuenow")).toBe("280");
    expect(window.localStorage.getItem("track_flow_files_sidebar_width")).toBe("280");
  });
});
