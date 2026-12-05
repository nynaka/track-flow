import { describe, expect, it } from "vitest";
import type { FileFolder, StoredFile } from "../../src/frontend/src/types/api";
import {
  buildFileFolderSelectOptions,
  buildFileTree,
  canDropOnFileFolder,
  collectFileFolderDescendantIds,
  countFileFolderDescendants,
  getFileFolderAncestors,
} from "../../src/frontend/src/utils/fileTree";

const folders: FileFolder[] = [
  { id: 1, parent_id: null, name: "Archive", created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z" },
  { id: 2, parent_id: null, name: "Specs", created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z" },
  { id: 3, parent_id: 2, name: "API", created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z" },
];

const files: StoredFile[] = [
  {
    id: 10,
    folder_id: null,
    sha256_hash: "a".repeat(64),
    original_filename: "root.txt",
    description: "",
    content_type: "text/plain",
    file_size: 100,
    reference_count: 0,
    created_at: "2026-12-01T00:00:00Z",
  },
  {
    id: 11,
    folder_id: 2,
    sha256_hash: "b".repeat(64),
    original_filename: "overview.pdf",
    description: "",
    content_type: "application/pdf",
    file_size: 200,
    reference_count: 1,
    created_at: "2026-12-01T00:00:00Z",
  },
  {
    id: 12,
    folder_id: 3,
    sha256_hash: "c".repeat(64),
    original_filename: "openapi.yaml",
    description: "",
    content_type: "text/yaml",
    file_size: 300,
    reference_count: 2,
    created_at: "2026-12-01T00:00:00Z",
  },
];

describe("fileTree utils", () => {
  it("builds a hierarchical tree with recursive totalFileCount", () => {
    const tree = buildFileTree(folders, files);
    expect(tree.files.map((f) => f.id)).toEqual([10]);
    expect(tree.folders.map((n) => n.folder.id)).toEqual([1, 2]);
    expect(tree.folders[0].totalFileCount).toBe(0);
    expect(tree.folders[1].totalFileCount).toBe(2);
    expect(tree.folders[1].folders[0].folder.id).toBe(3);
    expect(tree.folders[1].folders[0].totalFileCount).toBe(1);
  });

  it("validates drag-and-drop targets and blocks self/descendant circular drops", () => {
    // File moves
    expect(canDropOnFileFolder({ kind: "file", id: 10 }, 1, folders, files)).toBe(true);
    expect(canDropOnFileFolder({ kind: "file", id: 10 }, null, folders, files)).toBe(false);
    expect(canDropOnFileFolder({ kind: "file", id: 11 }, null, folders, files)).toBe(true);
    expect(canDropOnFileFolder({ kind: "file", id: 11 }, 2, folders, files)).toBe(false);
    expect(canDropOnFileFolder({ kind: "file", id: 11 }, 999, folders, files)).toBe(false);

    // Folder moves
    expect(canDropOnFileFolder({ kind: "folder", id: 3 }, 1, folders, files)).toBe(true);
    expect(canDropOnFileFolder({ kind: "folder", id: 3 }, null, folders, files)).toBe(true);
    expect(canDropOnFileFolder({ kind: "folder", id: 2 }, 2, folders, files)).toBe(false);
    expect(canDropOnFileFolder({ kind: "folder", id: 2 }, 3, folders, files)).toBe(false);
    expect(canDropOnFileFolder({ kind: "folder", id: 2 }, null, folders, files)).toBe(false);
  });

  it("collects descendants, counts files/in-use files, builds ancestors and select options", () => {
    expect(collectFileFolderDescendantIds(2, folders)).toEqual(new Set([2, 3]));
    expect(countFileFolderDescendants(2, folders, files)).toEqual({
      folderCount: 1,
      fileCount: 2,
      inUseFileCount: 2,
    });
    expect(getFileFolderAncestors(3, folders).map((f) => f.name)).toEqual(["Specs", "API"]);
    const options = buildFileFolderSelectOptions(folders, new Set([2, 3]));
    expect(options).toEqual([{ id: 1, label: "Archive" }]);
  });
});
