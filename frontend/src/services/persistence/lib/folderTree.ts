interface FolderNode {
  id: string;
  parentId: string | null;
}

export function subtreeIds(folders: FolderNode[], rootId: string): Set<string> {
  const ids = new Set([rootId]);

  for (const id of ids) {
    for (const folder of folders) {
      if (folder.parentId === id) ids.add(folder.id);
    }
  }
  return ids;
}

export function parentsFirst<T extends FolderNode>(folders: T[]): T[] {
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  return folders
    .filter(({ parentId }) => parentId === null || !byId.has(parentId))
    .flatMap((root) => [...subtreeIds(folders, root.id)])
    .flatMap((id) => byId.get(id) ?? []);
}
