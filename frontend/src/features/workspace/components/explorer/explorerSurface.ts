/** Where the explorer is on the screen, for the gestures that need to know what they are over. */
import type { Point } from '@/features/canvas/model/types';
import type { ExplorerRow } from '../../model/library';
import { rowIndexAt, type RowMetrics } from '../../model/rowGeometry';

export interface ExplorerSurface {
  /** The scroll area. */
  scroller: HTMLElement;
  /** The rows and the empty space below them. */
  tree: HTMLElement;
  /** The rows of this moment. They change during a gesture when a folder opens. */
  getRows: () => ExplorerRow[];
}

/** In window coordinates. Rows that are scrolled out of view count as well. */
export function measureRows(tree: HTMLElement): RowMetrics {
  const rows = tree.querySelectorAll('[data-item-id]');
  const { top, height } = (rows[0] ?? tree).getBoundingClientRect();
  return { top, height, count: rows.length };
}

export function rowAt(
  { tree, getRows }: Pick<ExplorerSurface, 'tree' | 'getRows'>,
  y: number,
): ExplorerRow | null {
  const index = rowIndexAt(y, measureRows(tree));
  return index === null ? null : (getRows()[index] ?? null);
}

export function isInside(element: HTMLElement, point: Point): boolean {
  const { top, bottom } = element.getBoundingClientRect();
  return !isBeside(element, point) && point.y >= top && point.y < bottom;
}

/** Whether the point is to the left or right of the element. */
export function isBeside(element: HTMLElement, { x }: Point): boolean {
  const { left, right } = element.getBoundingClientRect();
  return x < left || x >= right;
}

export function focusItem(tree: HTMLElement, itemId: string, options?: FocusOptions): void {
  tree.querySelector<HTMLElement>(`[data-item-id="${CSS.escape(itemId)}"]`)?.focus(options);
}
