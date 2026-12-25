/** Pure rules for moving folders and documents: what moves, and where it can go. */
import type { FolderRecord } from '@/services/persistence';
import type { ExplorerRow, LibraryItem } from './library';

/** Whether items can go to a folder, and which of them actually have to move. */
export type MoveCheck =
  | { type: 'allowed'; items: LibraryItem[] }
  | { type: 'blocked'; reason: 'into-itself' | 'already-there' };

/** Leaves out what is inside another of the items: a folder takes its content with it. */
export function topmostItems(items: LibraryItem[], folders: FolderRecord[]): LibraryItem[] {
  const ids = new Set(items.map(({ id }) => id));
  const parents = parentsById(folders);
  return items.filter(({ parentId }) => !pathUp(parents, parentId).some((id) => ids.has(id)));
}

/** `folderId` is null for the top level. */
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

/**
 * What is dropped on a folder goes into it, and what is dropped on a document goes beside it. Beside all
 * rows is `rootId`, the first level of the notebook.
 */
export function dropFolderId(row: ExplorerRow | null, rootId: string | null): string | null {
  if (!row) return rootId;
  return row.item.type === 'folder' ? row.item.id : row.item.parentId;
}

/** How a message names the items: “Sets”, or 3 items. */
export function describeItems(items: LibraryItem[]): string {
  const [first] = items;
  return first && items.length === 1 ? `“${first.name}”` : `${items.length} items`;
}

const MAX_LISTED = 3;

/** The names for the end of a message: “A”, “B” and 4 more. */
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

/**
 * The ids from a folder up to the top level, including its own. It also ends where folders lie in a
 * circle, which can happen for a moment until a move that conflicts with another device is refused.
 */
function pathUp(parents: Map<string, string | null>, folderId: string | null): string[] {
  const path: string[] = [];
  let id = folderId;
  while (id !== null && !path.includes(id)) {
    path.push(id);
    id = parents.get(id) ?? null;
  }
  return path;
}
