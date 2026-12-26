import type { DocumentMeta, FolderRecord } from '@/services/persistence';

export type LibraryItem =
  | { type: 'folder'; id: string; name: string; parentId: string | null }
  | {
      type: 'document';
      id: string;
      name: string;
      parentId: string | null;
      kind: DocumentMeta['kind'];
    };

export interface ExplorerRow {
  item: LibraryItem;

  level: number;

  expanded: boolean | null;

  position: number;
  siblingCount: number;
}

const nameOrder = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

function folderItem(folder: FolderRecord): LibraryItem {
  return { type: 'folder', id: folder.id, name: folder.name, parentId: folder.parentId };
}

export function documentItem(document: DocumentMeta): LibraryItem {
  const { id, title, folderId, kind } = document;
  return { type: 'document', id, name: title, parentId: folderId, kind };
}

export function explorerRows(
  folders: FolderRecord[],
  documents: DocumentMeta[],
  expandedFolders: ReadonlySet<string>,
  rootId: string | null = null,
): ExplorerRow[] {
  const items = [
    ...sortByName(folders.map(folderItem)),
    ...sortByName(documents.map(documentItem)),
  ];

  const rowsIn = (parentId: string | null, level: number): ExplorerRow[] => {
    const siblings = items.filter((item) => item.parentId === parentId);
    return siblings.flatMap((item, index) => {
      const expanded = item.type === 'folder' ? expandedFolders.has(item.id) : null;
      const row = { item, level, expanded, position: index + 1, siblingCount: siblings.length };
      return expanded ? [row, ...rowsIn(item.id, level + 1)] : [row];
    });
  };
  return rowsIn(rootId, 1);
}

export function folderPath(folders: FolderRecord[], folderId: string | null): string[] {
  const folder = folders.find(({ id }) => id === folderId);
  return folder ? [...folderPath(folders, folder.parentId), folder.name] : [];
}

export function recentDocuments(documents: DocumentMeta[]): DocumentMeta[] {
  return [...documents].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function uniqueName(base: string, taken: string[]): string {
  const used = new Set(taken);
  let name = base;
  for (let number = 2; used.has(name); number += 1) name = `${base} ${number}`;
  return name;
}

function sortByName(items: LibraryItem[]): LibraryItem[] {
  return items.sort((a, b) => nameOrder.compare(a.name, b.name));
}

export function mergeFetched<T extends { id: string }>(
  before: readonly T[],
  current: readonly T[],
  fetched: readonly T[],
  savingIds: ReadonlySet<string>,
): T[] {
  const byId = (records: readonly T[]) => new Map(records.map((record) => [record.id, record]));
  const known = byId(before);
  const kept = byId(current);
  const found = byId(fetched);
  const latest = (record: T): T => {
    const own = kept.get(record.id);
    const isNewer = own && (own !== known.get(record.id) || savingIds.has(record.id));
    return isNewer ? own : record;
  };
  return [
    ...fetched.filter(({ id }) => kept.has(id) || !known.has(id)).map(latest),
    ...current.filter(({ id }) => !known.has(id) && !found.has(id)),
  ];
}
