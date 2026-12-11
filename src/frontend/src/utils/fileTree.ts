import type { FileFolder, StoredFile } from "../types/api";

export const MIN_FILE_SIDEBAR_WIDTH = 200;
export const MAX_FILE_SIDEBAR_WIDTH = 640;
export const DEFAULT_FILE_SIDEBAR_WIDTH = 280;

export function clampFileSidebarWidth(
  width: number,
  min = MIN_FILE_SIDEBAR_WIDTH,
  max = MAX_FILE_SIDEBAR_WIDTH,
): number {
  return Math.min(max, Math.max(min, Math.round(width)));
}

export interface FileFolderTreeNode {
  folder: FileFolder;
  folders: FileFolderTreeNode[];
  files: StoredFile[];
  totalFileCount: number;
}

export interface FileTreeRoot {
  folders: FileFolderTreeNode[];
  files: StoredFile[];
}

export type FileTreeDragItem =
  | { kind: "folder"; id: number }
  | { kind: "file"; id: number };

export function buildFileTree(
  folders: readonly FileFolder[],
  files: readonly StoredFile[],
): FileTreeRoot {
  const folderById = new Map<number, FileFolder>(folders.map((f) => [f.id, f]));
  const childrenFolders = new Map<number | null, FileFolder[]>();
  const folderFiles = new Map<number | null, StoredFile[]>();

  for (const folder of folders) {
    const parentKey =
      folder.parent_id !== null && folderById.has(folder.parent_id) && folder.parent_id !== folder.id
        ? folder.parent_id
        : null;
    const list = childrenFolders.get(parentKey) ?? [];
    list.push(folder);
    childrenFolders.set(parentKey, list);
  }

  for (const file of files) {
    const folderKey =
      file.folder_id !== null && folderById.has(file.folder_id) ? file.folder_id : null;
    const list = folderFiles.get(folderKey) ?? [];
    list.push(file);
    folderFiles.set(folderKey, list);
  }

  const sortFolders = (list: FileFolder[]) =>
    [...list].sort((a, b) => a.name.localeCompare(b.name, "ja") || a.id - b.id);

  const visited = new Set<number>();
  const buildFolderNodes = (parentId: number | null): FileFolderTreeNode[] => {
    const list = sortFolders(childrenFolders.get(parentId) ?? []);
    const nodes: FileFolderTreeNode[] = [];
    for (const folder of list) {
      if (visited.has(folder.id)) continue;
      visited.add(folder.id);
      const childNodes = buildFolderNodes(folder.id);
      const directFiles = folderFiles.get(folder.id) ?? [];
      const totalFileCount =
        directFiles.length + childNodes.reduce((sum, n) => sum + n.totalFileCount, 0);
      nodes.push({
        folder,
        folders: childNodes,
        files: directFiles,
        totalFileCount,
      });
    }
    return nodes;
  };

  return {
    folders: buildFolderNodes(null),
    files: folderFiles.get(null) ?? [],
  };
}

export function collectFileFolderDescendantIds(
  folderId: number,
  folders: readonly FileFolder[],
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

export function canDropOnFileFolder(
  item: FileTreeDragItem,
  targetFolderId: number | null,
  folders: readonly FileFolder[],
  files: readonly StoredFile[],
): boolean {
  if (targetFolderId !== null && !folders.some((f) => f.id === targetFolderId)) {
    return false;
  }

  if (item.kind === "file") {
    const file = files.find((f) => f.id === item.id);
    if (!file) return false;
    return file.folder_id !== targetFolderId;
  }

  const folder = folders.find((f) => f.id === item.id);
  if (!folder) return false;
  if (folder.parent_id === targetFolderId) return false;
  if (targetFolderId !== null) {
    const forbiddenIds = collectFileFolderDescendantIds(folder.id, folders);
    if (forbiddenIds.has(targetFolderId)) return false;
  }
  return true;
}

export function countFileFolderDescendants(
  folderId: number,
  folders: readonly FileFolder[],
  files: readonly StoredFile[],
): { folderCount: number; fileCount: number; inUseFileCount: number } {
  const targetIds = collectFileFolderDescendantIds(folderId, folders);
  const folderCount = targetIds.size - 1;
  const matchingFiles = files.filter((f) => f.folder_id !== null && targetIds.has(f.folder_id));
  const inUseFileCount = matchingFiles.filter((f) => f.reference_count > 0).length;
  return { folderCount, fileCount: matchingFiles.length, inUseFileCount };
}

export function getFileFolderAncestors(
  folderId: number | null,
  folders: readonly FileFolder[],
): FileFolder[] {
  if (folderId === null) return [];
  const folderById = new Map<number, FileFolder>(folders.map((f) => [f.id, f]));
  const result: FileFolder[] = [];
  const visited = new Set<number>();
  let currId: number | null = folderId;
  while (currId !== null && !visited.has(currId)) {
    visited.add(currId);
    const folder = folderById.get(currId);
    if (!folder) break;
    result.push(folder);
    currId = folder.parent_id;
  }
  result.reverse();
  return result;
}

export function buildFileFolderSelectOptions(
  folders: readonly FileFolder[],
  excludeIds?: ReadonlySet<number>,
): Array<{ id: number; label: string }> {
  const tree = buildFileTree(folders, []);
  const options: Array<{ id: number; label: string }> = [];
  const walk = (nodes: FileFolderTreeNode[], depth: number) => {
    for (const node of nodes) {
      if (excludeIds?.has(node.folder.id)) continue;
      const prefix = depth > 0 ? `${"　".repeat(depth)}└ ` : "";
      options.push({ id: node.folder.id, label: `${prefix}${node.folder.name}` });
      walk(node.folders, depth + 1);
    }
  };
  walk(tree.folders, 0);
  return options;
}

export function getFileFolderPathLabel(
  folderId: number | null,
  folders: readonly FileFolder[],
  rootLabel = "ルート",
): string {
  if (folderId === null) return rootLabel;
  const ancestors = getFileFolderAncestors(folderId, folders);
  if (ancestors.length === 0) return rootLabel;
  return ancestors.map((f) => f.name).join(" / ");
}

export function getFileDisplayPath(
  file: Pick<StoredFile, "folder_id" | "original_filename">,
  folders: readonly FileFolder[],
): string {
  const folderPath = getFileFolderPathLabel(file.folder_id, folders, "");
  return folderPath ? `${folderPath} / ${file.original_filename}` : file.original_filename;
}

export function filterStoredFiles(
  files: readonly StoredFile[],
  folders: readonly FileFolder[],
  query: string,
  options?: { scopeFolderId?: number | null },
): StoredFile[] {
  const scopeFolderId = options?.scopeFolderId;
  const allowedFolderIds =
    scopeFolderId !== undefined && scopeFolderId !== null
      ? collectFileFolderDescendantIds(scopeFolderId, folders)
      : null;

  const tokens = query
    .trim()
    .toLowerCase()
    .split(/[\s\u3000]+/)
    .filter(Boolean);

  return files.filter((file) => {
    if (allowedFolderIds !== null) {
      if (file.folder_id === null || !allowedFolderIds.has(file.folder_id)) {
        return false;
      }
    }
    if (tokens.length === 0) return true;
    const folderPath = getFileFolderPathLabel(file.folder_id, folders, "");
    const haystack = [file.original_filename, file.description, file.sha256_hash, folderPath]
      .join(" ")
      .toLowerCase();
    return tokens.every((token) => haystack.includes(token));
  });
}
