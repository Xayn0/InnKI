/** Pure helpers for the folder hierarchy. */

interface FolderNode {
  id: string;
  parentId: string | null;
}

/** The ids of a folder and all folders below it, parents before children. */
export function subtreeIds(folders: FolderNode[], rootId: string): Set<string> {
  const ids = new Set([rootId]);
  // A Set also visits entries added during iteration, so this walks down level by level.
  for (const id of ids) {
    for (const folder of folders) {
      if (folder.parentId === id) ids.add(folder.id);
    }
  }
  return ids;
}

/** Orders folders so that every parent comes before its children. Some parents can be missing. */
export function parentsFirst<T extends FolderNode>(folders: T[]): T[] {
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  return folders
    .filter(({ parentId }) => parentId === null || !byId.has(parentId))
    .flatMap((root) => [...subtreeIds(folders, root.id)])
    .flatMap((id) => byId.get(id) ?? []);
}
