import type { ExplorerRow } from './library';

export interface Selection {
  ids: ReadonlySet<string>;

  anchorId: string | null;
}

export const NO_SELECTION: Selection = { ids: new Set(), anchorId: null };

export function selectOnly(id: string): Selection {
  return { ids: new Set([id]), anchorId: id };
}

export function toggleSelected({ ids }: Selection, id: string): Selection {
  const next = new Set(ids);
  if (!next.delete(id)) next.add(id);
  return { ids: next, anchorId: id };
}

export function selectAll(rows: ExplorerRow[]): Selection {
  return { ids: idsOf(rows), anchorId: rows[0]?.item.id ?? null };
}

export function selectRange(rows: ExplorerRow[], anchorId: string | null, id: string): Selection {
  const indexOf = (wanted: string | null) => rows.findIndex(({ item }) => item.id === wanted);
  const end = indexOf(id);
  const start = indexOf(anchorId);
  if (start === -1) return selectOnly(id);
  return {
    ids: idsOf(rows.slice(Math.min(start, end), Math.max(start, end) + 1)),
    anchorId,
  };
}

export function addToSelection(base: Selection, { ids, anchorId }: Selection): Selection {
  return { ids: new Set([...base.ids, ...ids]), anchorId };
}

export function isOneOfSeveral(rows: ExplorerRow[], { ids }: Selection, id: string): boolean {
  return ids.has(id) && rows.some(({ item }) => item.id !== id && ids.has(item.id));
}

export function closestRemainingId(
  previousRows: ExplorerRow[],
  rows: ExplorerRow[],
  id: string,
): string | null {
  const remaining = idsOf(rows);
  const previousIds = previousRows.map(({ item }) => item.id);
  const index = previousIds.indexOf(id);
  if (index === -1) return null;
  const inOrder = [...previousIds.slice(index), ...previousIds.slice(0, index).reverse()];
  return inOrder.find((candidate) => remaining.has(candidate)) ?? null;
}

export function followOpenDocument(
  selection: Selection,
  previousId: string | null,
  nextId: string | null,
): Selection {
  const isFollowing = previousId !== null && selection.ids.size === 1;
  if (!isFollowing || !selection.ids.has(previousId) || previousId === nextId) return selection;
  return nextId === null ? NO_SELECTION : selectOnly(nextId);
}

function idsOf(rows: ExplorerRow[]): Set<string> {
  return new Set(rows.map(({ item }) => item.id));
}
