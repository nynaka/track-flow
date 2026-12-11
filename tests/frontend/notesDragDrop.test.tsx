import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "../../src/frontend/node_modules/react-router-dom";
import { api, ApiError } from "../../src/frontend/src/api/client";
import { NotesPage } from "../../src/frontend/src/pages/NotesPage";
import type { NoteDetail, NoteFolder, NoteSummary } from "../../src/frontend/src/types/api";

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

const initialFolders: NoteFolder[] = [
  { id: 1, parent_id: null, name: "Archive", created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z" },
  { id: 2, parent_id: null, name: "Engineering", created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z" },
  { id: 3, parent_id: 2, name: "Backend", created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z" },
];

const initialNotes: NoteSummary[] = [
  { id: 10, folder_id: null, title: "Root Memo", created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z" },
  { id: 11, folder_id: 2, title: "Design Doc", created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z" },
];

function makeNoteDetail(note: NoteSummary, ancestors: Array<{ id: number; name: string }>): NoteDetail {
  return {
    ...note,
    content: "# Body",
    ancestors,
  };
}

describe("NotesPage drag-and-drop nesting and folder parent editing", () => {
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

  async function renderNotesPage(
    folders: NoteFolder[] = initialFolders,
    notes: NoteSummary[] = initialNotes,
  ) {
    vi.spyOn(api, "getNoteTree").mockResolvedValue({
      folders: folders.map((f) => ({ ...f })),
      notes: notes.map((n) => ({ ...n })),
    });
    await act(async () => {
      root.render(
        <MemoryRouter>
          <NotesPage />
        </MemoryRouter>,
      );
      await Promise.resolve();
    });
  }

  async function toggleExpandAllFolders() {
    const toggle = container.querySelector<HTMLButtonElement>(
      'button[role="switch"][aria-label="フォルダをすべて展開または折りたたむ"]',
    );
    expect(toggle).not.toBeNull();
    await act(async () => {
      toggle!.click();
    });
  }

  it("moves a note into a folder via drag-and-drop", async () => {
    await renderNotesPage();
    const updateNoteSpy = vi
      .spyOn(api, "updateNote")
      .mockResolvedValue(makeNoteDetail({ ...initialNotes[0], folder_id: 1 }, [{ id: 1, name: "Archive" }]));
    vi.spyOn(api, "getNoteTree").mockResolvedValue({
      folders: initialFolders,
      notes: [{ ...initialNotes[0], folder_id: 1 }, initialNotes[1]],
    });

    const noteRow = container.querySelector<HTMLElement>('[data-note-id="10"]');
    const archiveFolder = container.querySelector<HTMLElement>('[data-folder-id="1"]');
    expect(noteRow).not.toBeNull();
    expect(archiveFolder).not.toBeNull();

    const dt = createDragEvent("dragstart").dataTransfer!;
    await act(async () => {
      noteRow!.dispatchEvent(createDragEvent("dragstart", dt));
      archiveFolder!.dispatchEvent(createDragEvent("dragover", dt));
      archiveFolder!.dispatchEvent(createDragEvent("drop", dt));
      noteRow!.dispatchEvent(createDragEvent("dragend", dt));
      await Promise.resolve();
    });

    expect(updateNoteSpy).toHaveBeenCalledWith(10, { folder_id: 1 });
  });

  it("moves a nested note to the root drop zone via drag-and-drop", async () => {
    await renderNotesPage();
    await toggleExpandAllFolders();
    const updateNoteSpy = vi
      .spyOn(api, "updateNote")
      .mockResolvedValue(makeNoteDetail({ ...initialNotes[1], folder_id: null }, []));
    vi.spyOn(api, "getNoteTree").mockResolvedValue({
      folders: initialFolders,
      notes: [initialNotes[0], { ...initialNotes[1], folder_id: null }],
    });

    const noteRow = container.querySelector<HTMLElement>('[data-note-id="11"]');
    expect(noteRow).not.toBeNull();

    const dt = createDragEvent("dragstart").dataTransfer!;
    await act(async () => {
      noteRow!.dispatchEvent(createDragEvent("dragstart", dt));
    });

    const rootZone = container.querySelector<HTMLElement>('[data-drop-root="true"]');
    expect(rootZone).not.toBeNull();

    await act(async () => {
      rootZone!.dispatchEvent(createDragEvent("dragover", dt));
      rootZone!.dispatchEvent(createDragEvent("drop", dt));
      noteRow!.dispatchEvent(createDragEvent("dragend", dt));
      await Promise.resolve();
    });

    expect(updateNoteSpy).toHaveBeenCalledWith(11, { folder_id: null });
  });

  it("moves a folder into another folder and blocks circular drops into descendants", async () => {
    await renderNotesPage();
    await toggleExpandAllFolders();
    const updateFolderSpy = vi
      .spyOn(api, "updateNoteFolder")
      .mockResolvedValue({ ...initialFolders[2], parent_id: 1 });
    vi.spyOn(api, "getNoteTree").mockResolvedValue({
      folders: [initialFolders[0], initialFolders[1], { ...initialFolders[2], parent_id: 1 }],
      notes: initialNotes,
    });

    const engFolder = container.querySelector<HTMLElement>('[data-folder-id="2"]');
    const backendFolder = container.querySelector<HTMLElement>('[data-folder-id="3"]');
    const archiveFolder = container.querySelector<HTMLElement>('[data-folder-id="1"]');
    expect(engFolder).not.toBeNull();
    expect(backendFolder).not.toBeNull();
    expect(archiveFolder).not.toBeNull();

    // Attempt circular drop: Engineering (2) into its child Backend (3) -> must be ignored
    const dt1 = createDragEvent("dragstart").dataTransfer!;
    await act(async () => {
      engFolder!.dispatchEvent(createDragEvent("dragstart", dt1));
      backendFolder!.dispatchEvent(createDragEvent("dragover", dt1));
      backendFolder!.dispatchEvent(createDragEvent("drop", dt1));
      engFolder!.dispatchEvent(createDragEvent("dragend", dt1));
      await Promise.resolve();
    });
    expect(updateFolderSpy).not.toHaveBeenCalled();

    // Valid drop: Backend (3) into Archive (1)
    const dt2 = createDragEvent("dragstart").dataTransfer!;
    await act(async () => {
      backendFolder!.dispatchEvent(createDragEvent("dragstart", dt2));
      archiveFolder!.dispatchEvent(createDragEvent("dragover", dt2));
      archiveFolder!.dispatchEvent(createDragEvent("drop", dt2));
      backendFolder!.dispatchEvent(createDragEvent("dragend", dt2));
      await Promise.resolve();
    });
    expect(updateFolderSpy).toHaveBeenCalledWith(3, { parent_id: 1 });
  });

  it("rolls back optimistic update and shows error when move API fails", async () => {
    await renderNotesPage();
    await toggleExpandAllFolders();
    vi.spyOn(api, "updateNoteFolder").mockRejectedValue(
      new ApiError(400, "CIRCULAR_REFERENCE", "移動に失敗しました"),
    );

    const backendFolder = container.querySelector<HTMLElement>('[data-folder-id="3"]');
    const archiveFolder = container.querySelector<HTMLElement>('[data-folder-id="1"]');

    const dt = createDragEvent("dragstart").dataTransfer!;
    await act(async () => {
      backendFolder!.dispatchEvent(createDragEvent("dragstart", dt));
      archiveFolder!.dispatchEvent(createDragEvent("dragover", dt));
      archiveFolder!.dispatchEvent(createDragEvent("drop", dt));
      backendFolder!.dispatchEvent(createDragEvent("dragend", dt));
      await Promise.resolve();
    });

    expect(container.textContent).toContain("移動に失敗しました");
  });

  it("allows changing folder parent via edit modal while excluding self and descendants", async () => {
    await renderNotesPage();
    const updateFolderSpy = vi
      .spyOn(api, "updateNoteFolder")
      .mockResolvedValue({ ...initialFolders[1], parent_id: 1 });

    const editBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Engineering を編集"]',
    );
    expect(editBtn).not.toBeNull();

    await act(async () => {
      editBtn!.click();
    });

    const parentSelect = container.querySelector<HTMLSelectElement>(
      'select[aria-label="親フォルダ"]',
    );
    expect(parentSelect).not.toBeNull();
    const optionValues = Array.from(parentSelect!.options).map((o) => o.value);
    // Root ("") and Archive ("1") are selectable; Engineering ("2") and descendant Backend ("3") are excluded
    expect(optionValues).toEqual(["", "1"]);

    await act(async () => {
      parentSelect!.value = "1";
      parentSelect!.dispatchEvent(new Event("change", { bubbles: true }));
    });

    const submitBtn = Array.from(container.querySelectorAll<HTMLButtonElement>('button[type="submit"]')).find(
      (b) => b.textContent?.includes("保存"),
    );
    expect(submitBtn).not.toBeNull();
    await act(async () => {
      submitBtn!.click();
      await Promise.resolve();
    });

    expect(updateFolderSpy).toHaveBeenCalledWith(2, { name: "Engineering", parent_id: 1 });
  });

  it("collapses folder tree by default and toggles expand-all / collapse-all with switch", async () => {
    await renderNotesPage();

    const toggle = container.querySelector<HTMLButtonElement>(
      'button[role="switch"][aria-label="フォルダをすべて展開または折りたたむ"]',
    );
    expect(toggle).not.toBeNull();
    expect(toggle!.getAttribute("aria-checked")).toBe("false");

    // Top-level folders and root note are visible, nested folder/note are collapsed by default
    expect(container.querySelector('[data-folder-id="2"]')).not.toBeNull();
    expect(container.querySelector('[data-note-id="10"]')).not.toBeNull();
    expect(container.querySelector('[data-folder-id="3"]')).toBeNull();
    expect(container.querySelector('[data-note-id="11"]')).toBeNull();

    // Toggle ON -> expands all folders
    await toggleExpandAllFolders();
    expect(toggle!.getAttribute("aria-checked")).toBe("true");
    expect(container.querySelector('[data-folder-id="3"]')).not.toBeNull();
    expect(container.querySelector('[data-note-id="11"]')).not.toBeNull();

    // Toggle OFF -> collapses all folders
    await toggleExpandAllFolders();
    expect(toggle!.getAttribute("aria-checked")).toBe("false");
    expect(container.querySelector('[data-folder-id="3"]')).toBeNull();
    expect(container.querySelector('[data-note-id="11"]')).toBeNull();
  });

  it("sets dynamic pane height CSS variable based on viewport height", async () => {
    await renderNotesPage();
    const aside = container.querySelector<HTMLElement>('aside[aria-label="ノートフォルダツリー"]');
    const paneContainer = aside?.parentElement;
    expect(paneContainer).not.toBeNull();
    const paneHeightVar = paneContainer!.style.getPropertyValue("--notes-pane-h");
    expect(paneHeightVar).toMatch(/^\d+px$/);
  });

  it("shows virtual Favorites folder at top of tree sorted ascending by title and toggles favorite", async () => {
    const favNotes: NoteSummary[] = [
      { id: 10, folder_id: null, title: "Zebra Memo", is_favorite: true, created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z" },
      { id: 11, folder_id: 2, title: "Alpha Doc", is_favorite: true, created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z" },
      { id: 12, folder_id: null, title: "Beta Plain", is_favorite: false, created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z" },
    ];
    await renderNotesPage(initialFolders, favNotes);

    // Favorites folder is the very first <li> in the tree (sibling of top-level folders)
    const aside = container.querySelector<HTMLElement>('aside[aria-label="ノートフォルダツリー"]')!;
    const rootTreeList = aside.querySelector("ul")!;
    const firstItem = rootTreeList.firstElementChild as HTMLElement;
    expect(firstItem.getAttribute("data-favorites-folder")).toBe("true");

    // Collapsed by default -> favorite note links not rendered yet
    expect(firstItem.querySelector('[data-favorite-note-id]')).toBeNull();

    // Open Favorites folder -> shows Alpha Doc then Zebra Memo (ascending by title)
    const favHeaderBtn = firstItem.querySelector<HTMLButtonElement>("button")!;
    await act(async () => {
      favHeaderBtn.click();
    });
    const favItems = Array.from(
      firstItem.querySelectorAll<HTMLElement>("[data-favorite-note-id]"),
    );
    expect(favItems.map((el) => el.getAttribute("data-favorite-note-id"))).toEqual(["11", "10"]);

    // Clicking a note link inside Favorites loads that note
    const getNoteSpy = vi
      .spyOn(api, "getNote")
      .mockResolvedValue({ ...makeNoteDetail(favNotes[1], [{ id: 2, name: "Engineering" }]), is_favorite: true });
    const alphaLink = favItems[0].querySelector<HTMLButtonElement>("button")!;
    await act(async () => {
      alphaLink.click();
      await Promise.resolve();
    });
    expect(getNoteSpy).toHaveBeenCalledWith(11);

    // Toggle Beta Plain to favorite via tree row star button
    const updateNoteSpy = vi
      .spyOn(api, "updateNote")
      .mockResolvedValue({ ...makeNoteDetail(favNotes[2], []), is_favorite: true });
    const betaStarBtn = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Beta Plain をお気に入りに追加"]',
    )!;
    await act(async () => {
      betaStarBtn.click();
      await Promise.resolve();
    });
    expect(updateNoteSpy).toHaveBeenCalledWith(12, { is_favorite: true });

    // Now Favorites contains Alpha Doc (11), Beta Plain (12), Zebra Memo (10) in ascending title order
    const updatedFavItems = Array.from(
      firstItem.querySelectorAll<HTMLElement>("[data-favorite-note-id]"),
    );
    expect(updatedFavItems.map((el) => el.getAttribute("data-favorite-note-id"))).toEqual([
      "11",
      "12",
      "10",
    ]);
  });
});
