import { describe, expect, it } from "vitest";
import type { NoteFolder, NoteSummary } from "../../src/frontend/src/types/api";
import {
  MAX_SIDEBAR_WIDTH,
  MIN_NOTES_PANE_HEIGHT,
  MIN_SIDEBAR_WIDTH,
  NOTES_PANE_BOTTOM_OFFSET,
  buildNoteTree,
  calculateNotesPaneHeight,
  canDropOnFolder,
  clampSidebarWidth,
  collectFolderDescendantIds,
  countFolderDescendants,
  filterNoteTree,
  getFavoriteNotes,
} from "../../src/frontend/src/utils/noteTree";

const sampleFolders: NoteFolder[] = [
  { id: 1, parent_id: null, name: "Engineering", created_at: "", updated_at: "" },
  { id: 2, parent_id: 1, name: "Backend", created_at: "", updated_at: "" },
  { id: 3, parent_id: 2, name: "SQLite", created_at: "", updated_at: "" },
  { id: 4, parent_id: null, name: "Archive", created_at: "", updated_at: "" },
];

const sampleNotes: NoteSummary[] = [
  { id: 10, folder_id: null, title: "Root Memo", created_at: "", updated_at: "" },
  { id: 11, folder_id: 1, title: "Overview", created_at: "", updated_at: "" },
  { id: 12, folder_id: 3, title: "WAL Guide", created_at: "", updated_at: "" },
  { id: 13, folder_id: 4, title: "Old Spec", created_at: "", updated_at: "" },
];

describe("noteTree utilities", () => {
  it("builds root-less tree with folders before notes sorted by name/title", () => {
    const tree = buildNoteTree(sampleFolders, sampleNotes);
    // Top level has 2 folders (Archive, Engineering) + 1 root note (Root Memo)
    expect(tree.folders.map((f) => f.folder.name)).toEqual(["Archive", "Engineering"]);
    expect(tree.notes.map((n) => n.title)).toEqual(["Root Memo"]);

    const eng = tree.folders[1];
    expect(eng.folders.map((f) => f.folder.name)).toEqual(["Backend"]);
    expect(eng.notes.map((n) => n.title)).toEqual(["Overview"]);
    expect(eng.folders[0].folders[0].notes.map((n) => n.title)).toEqual(["WAL Guide"]);
  });

  it("counts all descendant folders and notes recursively for delete confirmation", () => {
    expect(countFolderDescendants(1, sampleFolders, sampleNotes)).toEqual({
      folderCount: 2,
      noteCount: 2,
    });
    expect(countFolderDescendants(3, sampleFolders, sampleNotes)).toEqual({
      folderCount: 0,
      noteCount: 1,
    });
  });

  it("filters notes by keyword and keeps ancestor folders visible", () => {
    const filtered = filterNoteTree(sampleFolders, sampleNotes, "wal");
    expect(filtered.notes.map((n) => n.id)).toEqual([12]);
    expect(filtered.folders.map((f) => f.id).sort((a, b) => a - b)).toEqual([1, 2, 3]);
  });

  it("clamps sidebar width between min and max bounds", () => {
    expect(clampSidebarWidth(50)).toBe(MIN_SIDEBAR_WIDTH);
    expect(clampSidebarWidth(1200)).toBe(MAX_SIDEBAR_WIDTH);
    expect(clampSidebarWidth(320)).toBe(320);
  });

  it("collects a folder and all of its descendant folder ids", () => {
    expect(Array.from(collectFolderDescendantIds(1, sampleFolders)).sort((a, b) => a - b)).toEqual([
      1, 2, 3,
    ]);
    expect(Array.from(collectFolderDescendantIds(3, sampleFolders))).toEqual([3]);
  });

  it("validates note drag-and-drop targets", () => {
    // Root Memo (id=10, folder_id=null) -> folder 1 is valid, root (null) is no-op
    expect(canDropOnFolder({ kind: "note", id: 10 }, 1, sampleFolders, sampleNotes)).toBe(true);
    expect(canDropOnFolder({ kind: "note", id: 10 }, null, sampleFolders, sampleNotes)).toBe(false);
    // Overview (id=11, folder_id=1) -> folder 4 or root (null) is valid, same folder 1 is no-op
    expect(canDropOnFolder({ kind: "note", id: 11 }, 4, sampleFolders, sampleNotes)).toBe(true);
    expect(canDropOnFolder({ kind: "note", id: 11 }, null, sampleFolders, sampleNotes)).toBe(true);
    expect(canDropOnFolder({ kind: "note", id: 11 }, 1, sampleFolders, sampleNotes)).toBe(false);
    // Unknown target folder or unknown note is invalid
    expect(canDropOnFolder({ kind: "note", id: 11 }, 999, sampleFolders, sampleNotes)).toBe(false);
    expect(canDropOnFolder({ kind: "note", id: 999 }, 1, sampleFolders, sampleNotes)).toBe(false);
  });

  it("validates folder drag-and-drop targets and prevents circular references", () => {
    // Engineering (id=1, parent_id=null) -> Archive (id=4) is valid
    expect(canDropOnFolder({ kind: "folder", id: 1 }, 4, sampleFolders, sampleNotes)).toBe(true);
    // Self or descendants (1, 2, 3) are forbidden
    expect(canDropOnFolder({ kind: "folder", id: 1 }, 1, sampleFolders, sampleNotes)).toBe(false);
    expect(canDropOnFolder({ kind: "folder", id: 1 }, 2, sampleFolders, sampleNotes)).toBe(false);
    expect(canDropOnFolder({ kind: "folder", id: 1 }, 3, sampleFolders, sampleNotes)).toBe(false);
    // Already at root -> root is no-op
    expect(canDropOnFolder({ kind: "folder", id: 1 }, null, sampleFolders, sampleNotes)).toBe(
      false,
    );
    // Nested folder SQLite (id=3, parent_id=2) -> root (null) or Engineering (id=1) is valid, current parent (2) is no-op
    expect(canDropOnFolder({ kind: "folder", id: 3 }, null, sampleFolders, sampleNotes)).toBe(true);
    expect(canDropOnFolder({ kind: "folder", id: 3 }, 1, sampleFolders, sampleNotes)).toBe(true);
    expect(canDropOnFolder({ kind: "folder", id: 3 }, 2, sampleFolders, sampleNotes)).toBe(false);
  });

  it("calculates dynamic notes pane height leaving a fixed bottom offset from viewport", () => {
    expect(calculateNotesPaneHeight(900, 180)).toBe(900 - 180 - NOTES_PANE_BOTTOM_OFFSET);
    expect(calculateNotesPaneHeight(1200, 200.7)).toBe(
      Math.floor(1200 - 200.7 - NOTES_PANE_BOTTOM_OFFSET),
    );
    // Clamps to minimum height on very short viewports
    expect(calculateNotesPaneHeight(400, 200)).toBe(MIN_NOTES_PANE_HEIGHT);
  });

  it("extracts favorite notes sorted ascending by title", () => {
    const notesWithFavs: NoteSummary[] = [
      { id: 1, folder_id: null, title: "Zebra Note", is_favorite: true, created_at: "", updated_at: "" },
      { id: 2, folder_id: 1, title: "Normal Note", is_favorite: false, created_at: "", updated_at: "" },
      { id: 3, folder_id: 2, title: "Alpha Note", is_favorite: true, created_at: "", updated_at: "" },
      { id: 4, folder_id: 1, title: "Beta Note", is_favorite: true, created_at: "", updated_at: "" },
    ];
    expect(getFavoriteNotes(notesWithFavs).map((n) => n.title)).toEqual([
      "Alpha Note",
      "Beta Note",
      "Zebra Note",
    ]);
  });
});
