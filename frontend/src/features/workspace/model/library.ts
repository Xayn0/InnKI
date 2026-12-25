/** Pure helpers for the user's folders and documents: naming, hierarchy and the explorer's rows. */
import type { DocumentMeta, FolderRecord } from '@/services/persistence';

/** Anything the explorer lists. */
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
  /** 1 for top-level items, as in `aria-level`. */
  level: number;
  /** Null for documents, which cannot expand. */
  expanded: boolean | null;
  /** 1-based position among its siblings, and their number (for screen readers). */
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

/**
 * The visible rows of the folder tree below `rootId`, top to bottom: folders first, both sorted by name.
 */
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

/** Folder names from the top level down to `folderId`; empty for the top level. */
export function folderPath(folders: FolderRecord[], folderId: string | null): string[] {
  const folder = folders.find(({ id }) => id === folderId);
  return folder ? [...folderPath(folders, folder.parentId), folder.name] : [];
}

/** Most recently edited first. */
export function recentDocuments(documents: DocumentMeta[]): DocumentMeta[] {
  return [...documents].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

/** `base`, or "base 2", "base 3", ... if the name is taken. */
export function uniqueName(base: string, taken: string[]): string {
  const used = new Set(taken);
  let name = base;
  for (let number = 2; used.has(name); number += 1) name = `${base} ${number}`;
  return name;
}

function sortByName(items: LibraryItem[]): LibraryItem[] {
  return items.sort((a, b) => nameOrder.compare(a.name, b.name));
}

/**
 * The up-to-date list after a request for it. The user may have created, deleted, renamed or moved
 * something while the request was running, which `fetched` does not know about yet. `savingIds` are
 * the records whose changes were still on their way when the request started.
 */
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
