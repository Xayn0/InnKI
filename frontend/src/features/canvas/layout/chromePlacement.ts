/** Places small floating controls next to content, in screen pixels and always reachable. */
import { rectBottom, rectRight, rectsIntersect } from '../model/geometry';
import type { Point, Rect, Size } from '../model/types';

const MARGIN = 8;
const GAP = 10;
/** The canvas toolbar occupies the top edge. */
const TOP_CHROME = 64;

/**
 * Centered above the selection, below it when there is no room, else at the top. Null when the
 * selection is entirely off screen.
 */
export function placeSelectionToolbar(
  selection: Rect,
  toolbar: Size,
  viewport: Size,
): Point | null {
  if (!isVisible(selection, viewport)) return null;
  const above = selection.y - GAP - toolbar.height;
  const below = rectBottom(selection) + GAP;
  const fitsBelow = below + toolbar.height + MARGIN <= viewport.height;
  return {
    x: clamp(
      selection.x + (selection.width - toolbar.width) / 2,
      MARGIN,
      viewport.width - toolbar.width - MARGIN,
    ),
    y: above >= TOP_CHROME ? above : fitsBelow ? below : TOP_CHROME,
  };
}

/**
 * Just above the top-right corner of a proposal, moved along with its visible part when that
 * corner is off screen. Null when nothing of the proposal is visible.
 */
export function placePreviewActions(target: Rect, actions: Size, viewport: Size): Point | null {
  if (!isVisible(target, viewport)) return null;
  return {
    x: clamp(rectRight(target) - actions.width, MARGIN, viewport.width - actions.width - MARGIN),
    y: clamp(
      target.y - actions.height - GAP / 2,
      TOP_CHROME,
      viewport.height - actions.height - MARGIN,
    ),
  };
}

function isVisible(rect: Rect, viewport: Size): boolean {
  return rectsIntersect(rect, { x: 0, y: 0, ...viewport });
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
