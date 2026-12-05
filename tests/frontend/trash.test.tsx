import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "../../src/frontend/node_modules/react-router-dom";
import { api } from "../../src/frontend/src/api/client";
import { FilesPage } from "../../src/frontend/src/pages/FilesPage";
import { NotesPage } from "../../src/frontend/src/pages/NotesPage";
import { getRemainingTrashDays } from "../../src/frontend/src/utils/trash";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

async function flush() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

describe("trash utils", () => {
  it("computes remaining days until auto-purge clamped at 0", () => {
    const now = new Date("2026-12-05T00:00:00Z");
    expect(getRemainingTrashDays("2027-03-05T00:00:00Z", now)).toBe(90);
    expect(getRemainingTrashDays("2026-12-06T00:00:00Z", now)).toBe(1);
    expect(getRemainingTrashDays("2026-12-04T00:00:00Z", now)).toBe(0);
  });
});

describe("NotesPage trash tab", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    vi.restoreAllMocks();
    vi.spyOn(window, "confirm").mockReturnValue(true);
    vi.spyOn(api, "getNoteTree").mockResolvedValue({ folders: [], notes: [] });
    vi.spyOn(api, "listActionCandidates").mockResolvedValue([]);
    vi.spyOn(api, "getNoteTrash").mockResolvedValue({
      retention_days: 90,
      folders: [
        {
          id: 10,
          parent_id: null,
          name: "旧設計フォルダ",
          folder_path: "",
          deleted_at: "2026-12-01T00:00:00Z",
          expires_at: "2027-03-01T00:00:00Z",
          created_at: "2026-11-01T00:00:00Z",
          updated_at: "2026-12-01T00:00:00Z",
        },
      ],
      notes: [
        {
          id: 20,
          folder_id: 10,
          folder_path: "旧設計フォルダ",
          title: "削除済みメモ",
          content_preview: "プレビュー本文",
          deleted_at: "2026-12-02T00:00:00Z",
          expires_at: "2027-03-02T00:00:00Z",
          created_at: "2026-11-02T00:00:00Z",
          updated_at: "2026-12-02T00:00:00Z",
        },
      ],
    });
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it("switches to trash tab, restores a note, and purges selected items", async () => {
    const restoreNoteSpy = vi.spyOn(api, "restoreNote").mockResolvedValue({
      id: 20,
      folder_id: null,
      title: "削除済みメモ",
      content: "プレビュー本文",
      ancestors: [],
      created_at: "2026-11-02T00:00:00Z",
      updated_at: "2026-12-05T00:00:00Z",
    });
    const purgeSpy = vi
      .spyOn(api, "purgeNoteTrash")
      .mockResolvedValue({ deleted_notes: 0, deleted_folders: 1 });

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/notes"]}>
          <NotesPage />
        </MemoryRouter>,
      );
    });
    await flush();
    await flush();

    // Open trash tab
    const trashTab = Array.from(
      container.querySelectorAll<HTMLButtonElement>('[role="tab"]'),
    ).find((b) => b.textContent?.includes("ゴミ箱"));
    expect(trashTab).toBeTruthy();
    expect(trashTab!.textContent).toContain("2");

    await act(async () => {
      trashTab!.click();
    });
    await flush();

    expect(container.textContent).toContain("旧設計フォルダ");
    expect(container.textContent).toContain("削除済みメモ");
    expect(container.textContent).toContain("90 日");

    // Restore note
    const notesSection = container.querySelector('[aria-label="ゴミ箱のノート"]');
    const restoreBtn = Array.from(
      notesSection?.querySelectorAll<HTMLButtonElement>("button") ?? [],
    ).find((b) => b.textContent?.includes("復元"));
    expect(restoreBtn).toBeTruthy();
    await act(async () => {
      restoreBtn!.click();
    });
    await flush();
    expect(restoreNoteSpy).toHaveBeenCalledWith(20);

    // Select folder checkbox and purge selected
    const folderCheckbox = container.querySelector<HTMLInputElement>(
      'input[type="checkbox"][aria-label="フォルダ 旧設計フォルダ を選択"]',
    );
    expect(folderCheckbox).toBeTruthy();
    await act(async () => {
      folderCheckbox!.click();
    });
    await flush();

    const purgeBtn = Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find((b) =>
      b.textContent?.includes("選択項目を完全に削除"),
    );
    expect(purgeBtn).toBeTruthy();
    await act(async () => {
      purgeBtn!.click();
    });
    await flush();
    expect(purgeSpy).toHaveBeenCalledWith({ note_ids: [], folder_ids: [10] });
  });
});

describe("FilesPage trash tab", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    vi.restoreAllMocks();
    vi.spyOn(window, "confirm").mockReturnValue(true);
    vi.spyOn(api, "listFiles").mockResolvedValue([]);
    vi.spyOn(api, "listFileFolders").mockResolvedValue([]);
    vi.spyOn(api, "listTrashedFileFolders").mockResolvedValue([]);
    vi.spyOn(api, "listTrashedFiles").mockResolvedValue([
      {
        id: 77,
        sha256_hash: "a".repeat(64),
        original_filename: "old_spec.pdf",
        description: "古い仕様書",
        content_type: "application/pdf",
        file_size: 2048,
        created_at: "2026-11-01T00:00:00Z",
        deleted_at: "2026-12-01T00:00:00Z",
        expires_at: "2027-03-01T00:00:00Z",
      },
    ]);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it("switches to trash tab, restores a file, and purges selected files", async () => {
    const restoreFileSpy = vi.spyOn(api, "restoreFile").mockResolvedValue({
      id: 77,
      folder_id: null,
      sha256_hash: "a".repeat(64),
      original_filename: "old_spec.pdf",
      description: "古い仕様書",
      content_type: "application/pdf",
      file_size: 2048,
      reference_count: 0,
      created_at: "2026-11-01T00:00:00Z",
      references: [],
    });
    const purgeSpy = vi
      .spyOn(api, "purgeFileTrash")
      .mockResolvedValue({ deleted_count: 1, freed_bytes: 2048 });

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/files"]}>
          <FilesPage />
        </MemoryRouter>,
      );
    });
    await flush();
    await flush();

    const trashTab = Array.from(
      container.querySelectorAll<HTMLButtonElement>('[role="tab"]'),
    ).find((b) => b.textContent?.includes("ゴミ箱"));
    expect(trashTab).toBeTruthy();
    expect(trashTab!.textContent).toContain("1");

    await act(async () => {
      trashTab!.click();
    });
    await flush();

    expect(container.textContent).toContain("old_spec.pdf");
    expect(container.textContent).toContain("90 日");

    // Restore
    const restoreBtn = Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find(
      (b) => b.textContent?.includes("復元"),
    );
    expect(restoreBtn).toBeTruthy();
    await act(async () => {
      restoreBtn!.click();
    });
    await flush();
    expect(restoreFileSpy).toHaveBeenCalledWith(77);

    // Select & purge
    const fileCheckbox = container.querySelector<HTMLInputElement>(
      'input[type="checkbox"][aria-label="old_spec.pdf を選択"]',
    );
    expect(fileCheckbox).toBeTruthy();
    await act(async () => {
      fileCheckbox!.click();
    });
    await flush();

    const purgeBtn = Array.from(container.querySelectorAll<HTMLButtonElement>("button")).find((b) =>
      b.textContent?.includes("選択したファイルを完全に削除"),
    );
    expect(purgeBtn).toBeTruthy();
    await act(async () => {
      purgeBtn!.click();
    });
    await flush();
    expect(purgeSpy).toHaveBeenCalledWith([77], []);
  });
});
