import type { Point } from '@/features/canvas/model/types';
import type { ExplorerRow } from '../../model/library';
import { rowIndexAt, type RowMetrics } from '../../model/rowGeometry';

export interface ExplorerSurface {
  scroller: HTMLElement;

  tree: HTMLElement;

  getRows: () => ExplorerRow[];
}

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

export function isBeside(element: HTMLElement, { x }: Point): boolean {
  const { left, right } = element.getBoundingClientRect();
  return x < left || x >= right;
}

export function focusItem(tree: HTMLElement, itemId: string, options?: FocusOptions): void {
  tree.querySelector<HTMLElement>(`[data-item-id="${CSS.escape(itemId)}"]`)?.focus(options);
}
