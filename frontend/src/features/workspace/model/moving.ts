import type { FolderRecord } from '@/services/persistence';
import type { ExplorerRow, LibraryItem } from './library';

export type MoveCheck =
  | { type: 'allowed'; items: LibraryItem[] }
  | { type: 'blocked'; reason: 'into-itself' | 'already-there' };

export function topmostItems(items: LibraryItem[], folders: FolderRecord[]): LibraryItem[] {
  const ids = new Set(items.map(({ id }) => id));
  const parents = parentsById(folders);
  return items.filter(({ parentId }) => !pathUp(parents, parentId).some((id) => ids.has(id)));
}

export function checkMove(
  items: LibraryItem[],
  folderId: string | null,
  folders: FolderRecord[],
): MoveCheck {
  const ids = new Set(items.map(({ id }) => id));
  if (pathUp(parentsById(folders), folderId).some((id) => ids.has(id))) {
    return { type: 'blocked', reason: 'into-itself' };
  }
  const moving = topmostItems(items, folders).filter(({ parentId }) => parentId !== folderId);
  return moving.length > 0
    ? { type: 'allowed', items: moving }
    : { type: 'blocked', reason: 'already-there' };
}

export function dropFolderId(row: ExplorerRow | null, rootId: string | null): string | null {
  if (!row) return rootId;
  return row.item.type === 'folder' ? row.item.id : row.item.parentId;
}

export function describeItems(items: LibraryItem[]): string {
  const [first] = items;
  return first && items.length === 1 ? `“${first.name}”` : `${items.length} items`;
}

const MAX_LISTED = 3;

export function listNames(items: LibraryItem[]): string {
  const names = items.map(({ name }) => `“${name}”`);
  const listed = names.length > MAX_LISTED ? names.slice(0, MAX_LISTED - 1) : names;
  const rest = names.length - listed.length;
  const parts = rest > 0 ? [...listed, `${rest} more`] : listed;
  const last = parts.at(-1) ?? '';
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${last}` : last;
}

function parentsById(folders: FolderRecord[]): Map<string, string | null> {
  return new Map(folders.map(({ id, parentId }) => [id, parentId]));
}

function pathUp(parents: Map<string, string | null>, folderId: string | null): string[] {
  const path: string[] = [];
  let id = folderId;
  while (id !== null && !path.includes(id)) {
    path.push(id);
    id = parents.get(id) ?? null;
  }
  return path;
}
