/** Pure geometry of the explorer. All rows have the same height and lie directly below each other. */
import type { ExplorerRow } from './library';

export interface RowMetrics {
  /** Upper edge of the first row. */
  top: number;
  height: number;
  count: number;
}

/** Positions in the list of rows, `last` included. */
export interface RowSpan {
  first: number;
  last: number;
}

export function rowIndexAt(y: number, metrics: RowMetrics): number | null {
  return rowsBetween(y, y, metrics)?.first ?? null;
}

/** The rows that a rectangle from one height to the other touches. */
export function rowsBetween(y1: number, y2: number, metrics: RowMetrics): RowSpan | null {
  const { top, height, count } = metrics;
  const first = Math.max(0, Math.floor((Math.min(y1, y2) - top) / height));
  const last = Math.min(count - 1, Math.floor((Math.max(y1, y2) - top) / height));
  return first <= last ? { first, last } : null;
}

/** A row together with everything that is shown inside it. */
export function subtreeSpan(rows: ExplorerRow[], id: string): RowSpan | null {
  const first = rows.findIndex(({ item }) => item.id === id);
  const folder = rows[first];
  if (!folder) return null;
  let last = first;
  while ((rows[last + 1]?.level ?? 0) > folder.level) last += 1;
  return { first, last };
}
