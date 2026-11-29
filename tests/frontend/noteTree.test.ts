import { describe, expect, it } from "vitest";
import type { NoteFolder, NoteSummary } from "../../src/frontend/src/types/api";
import {
  MAX_SIDEBAR_WIDTH,
  MIN_SIDEBAR_WIDTH,
  buildNoteTree,
  clampSidebarWidth,
  countFolderDescendants,
  filterNoteTree,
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
});
