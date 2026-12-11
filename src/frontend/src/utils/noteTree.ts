import type { NoteFolder, NoteSummary } from "../types/api";

export const MIN_SIDEBAR_WIDTH = 180;
export const MAX_SIDEBAR_WIDTH = 560;
export const DEFAULT_SIDEBAR_WIDTH = 280;
export const MIN_NOTES_PANE_HEIGHT = 360;
export const NOTES_PANE_BOTTOM_OFFSET = 24;

export function calculateNotesPaneHeight(
  viewportHeight: number,
  containerTop: number,
  bottomOffset = NOTES_PANE_BOTTOM_OFFSET,
  minHeight = MIN_NOTES_PANE_HEIGHT,
): number {
  return Math.max(minHeight, Math.floor(viewportHeight - containerTop - bottomOffset));
}

export interface NoteFolderTreeNode {
  folder: NoteFolder;
  folders: NoteFolderTreeNode[];
  notes: NoteSummary[];
}

export interface NoteTreeRoot {
  folders: NoteFolderTreeNode[];
  notes: NoteSummary[];
}

export type NoteTreeDragItem =
  | { kind: "folder"; id: number }
  | { kind: "note"; id: number };

export function clampSidebarWidth(
  width: number,
  min = MIN_SIDEBAR_WIDTH,
  max = MAX_SIDEBAR_WIDTH,
): number {
  return Math.min(max, Math.max(min, Math.round(width)));
}

export function getFavoriteNotes(notes: readonly NoteSummary[]): NoteSummary[] {
  return notes
    .filter((n) => Boolean(n.is_favorite))
    .sort((a, b) => a.title.localeCompare(b.title, "ja") || a.id - b.id);
}

export function buildNoteTree(
  folders: readonly NoteFolder[],
  notes: readonly NoteSummary[],
): NoteTreeRoot {
  const folderById = new Map<number, NoteFolder>(folders.map((f) => [f.id, f]));
  const childrenFolders = new Map<number | null, NoteFolder[]>();
  const folderNotes = new Map<number | null, NoteSummary[]>();

  for (const folder of folders) {
    const parentKey =
      folder.parent_id !== null && folderById.has(folder.parent_id) && folder.parent_id !== folder.id
        ? folder.parent_id
        : null;
    const list = childrenFolders.get(parentKey) ?? [];
    list.push(folder);
    childrenFolders.set(parentKey, list);
  }

  for (const note of notes) {
    const folderKey =
      note.folder_id !== null && folderById.has(note.folder_id) ? note.folder_id : null;
    const list = folderNotes.get(folderKey) ?? [];
    list.push(note);
    folderNotes.set(folderKey, list);
  }

  const sortFolders = (list: NoteFolder[]) =>
    [...list].sort((a, b) => a.name.localeCompare(b.name, "ja") || a.id - b.id);
  const sortNotes = (list: NoteSummary[]) =>
    [...list].sort((a, b) => a.title.localeCompare(b.title, "ja") || a.id - b.id);

  const visited = new Set<number>();
  const buildFolderNodes = (parentId: number | null): NoteFolderTreeNode[] => {
    const list = sortFolders(childrenFolders.get(parentId) ?? []);
    const nodes: NoteFolderTreeNode[] = [];
    for (const folder of list) {
      if (visited.has(folder.id)) continue;
      visited.add(folder.id);
      nodes.push({
        folder,
        folders: buildFolderNodes(folder.id),
        notes: sortNotes(folderNotes.get(folder.id) ?? []),
      });
    }
    return nodes;
  };

  return {
    folders: buildFolderNodes(null),
    notes: sortNotes(folderNotes.get(null) ?? []),
  };
}

export function collectFolderDescendantIds(
  folderId: number,
  folders: readonly NoteFolder[],
): Set<number> {
  const targetIds = new Set<number>([folderId]);
  let added = true;
  while (added) {
    added = false;
    for (const f of folders) {
      if (f.parent_id !== null && targetIds.has(f.parent_id) && !targetIds.has(f.id)) {
        targetIds.add(f.id);
        added = true;
      }
    }
  }
  return targetIds;
}

export function canDropOnFolder(
  item: NoteTreeDragItem,
  targetFolderId: number | null,
  folders: readonly NoteFolder[],
  notes: readonly NoteSummary[],
): boolean {
  if (targetFolderId !== null && !folders.some((f) => f.id === targetFolderId)) {
    return false;
  }

  if (item.kind === "note") {
    const note = notes.find((n) => n.id === item.id);
    if (!note) return false;
    return note.folder_id !== targetFolderId;
  }

  const folder = folders.find((f) => f.id === item.id);
  if (!folder) return false;
  if (folder.parent_id === targetFolderId) return false;
  if (targetFolderId !== null) {
    const forbiddenIds = collectFolderDescendantIds(folder.id, folders);
    if (forbiddenIds.has(targetFolderId)) return false;
  }
  return true;
}

export function countFolderDescendants(
  folderId: number,
  folders: readonly NoteFolder[],
  notes: readonly NoteSummary[],
): { folderCount: number; noteCount: number } {
  const targetIds = collectFolderDescendantIds(folderId, folders);
  const folderCount = targetIds.size - 1;
  const noteCount = notes.filter((n) => n.folder_id !== null && targetIds.has(n.folder_id)).length;
  return { folderCount, noteCount };
}

export function filterNoteTree(
  folders: readonly NoteFolder[],
  notes: readonly NoteSummary[],
  keyword: string,
): { folders: NoteFolder[]; notes: NoteSummary[] } {
  const q = keyword.trim().toLowerCase();
  if (!q) {
    return { folders: [...folders], notes: [...notes] };
  }

  const folderById = new Map<number, NoteFolder>(folders.map((f) => [f.id, f]));
  const matchingNotes = notes.filter((n) => n.title.toLowerCase().includes(q));
  const includedFolderIds = new Set<number>();

  const addAncestors = (folderId: number | null) => {
    let curr = folderId;
    while (curr !== null && !includedFolderIds.has(curr)) {
      includedFolderIds.add(curr);
      curr = folderById.get(curr)?.parent_id ?? null;
    }
  };

  for (const note of matchingNotes) {
    addAncestors(note.folder_id);
  }
  for (const folder of folders) {
    if (folder.name.toLowerCase().includes(q)) {
      addAncestors(folder.id);
    }
  }

  return {
    folders: folders.filter((f) => includedFolderIds.has(f.id)),
    notes: matchingNotes,
  };
}
