/** Pure rules for selecting several rows of the explorer. */
import type { ExplorerRow } from './library';

export interface Selection {
  ids: ReadonlySet<string>;
  /** Where a range starts that Shift extends: the row that was chosen last without Shift. */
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

/** Selects from the anchor to `id`, in either direction. Without a visible anchor, only `id`. */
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

/** `selection` with everything in `base` as well. */
export function addToSelection(base: Selection, { ids, anchorId }: Selection): Selection {
  return { ids: new Set([...base.ids, ...ids]), anchorId };
}

/**
 * Someone who switches to another tab expects the explorer to follow. That is only the case while
 * nothing but the open document is selected: what was chosen on purpose stays.
 */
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
