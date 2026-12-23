/** Places small floating controls next to content, in screen pixels and always reachable. */
import { clamp } from '@/shared/lib/clamp';
import {
  intersection,
  rectArea,
  rectBottom,
  rectRight,
  rectsIntersect,
  rectUnion,
} from '../model/geometry';
import type { Point, Rect, Size } from '../model/types';

const MARGIN = 8;
const GAP = 10;
/** The canvas toolbar occupies the top edge. */
const TOP_CHROME = 64;
/** The top of an AI result says how the AI read the question, so it is covered last. */
const TITLE_HEIGHT = 40;
const TITLE_COST = 100;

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

interface PreviewActionsRequest {
  /** What the proposal shows, or for a mark what is drawn. */
  target: Rect;
  /** The remark next to a mark. */
  note?: Rect;
  /** Size of the buttons. */
  actions: Size;
  viewport: Size;
  /** What else is on screen. */
  obstacles: readonly Rect[];
}

/**
 * Next to a proposal, where the buttons cover neither the proposal nor any of the `obstacles`:
 * above its right corner, else beside it, else below it, else behind its
 * note. When all of these spots are taken, or cut off by the edge of the screen, the one
 * that covers least wins. Null when nothing of the proposal is visible.
 */
export function placePreviewActions({
  target,
  note = target,
  actions,
  viewport,
  obstacles,
}: PreviewActionsRequest): Point | null {
  if (!isVisible(target, viewport)) return null;
  const gap = GAP / 2;
  const alignedRight = rectRight(target) - actions.width;
  const below = rectBottom(target) + gap;
  const beside = ({ x, y, width, height }: Rect) => ({
    x: x + width + gap,
    y: y + (height - actions.height) / 2,
  });
  const spots = [
    { x: alignedRight, y: target.y - gap - actions.height },
    beside(target),
    { x: alignedRight, y: below },
    { x: target.x, y: below },
    beside(note),
  ].map(({ x, y }) => ({
    x: clamp(x, MARGIN, viewport.width - actions.width - MARGIN),
    y: clamp(y, TOP_CHROME, viewport.height - actions.height - MARGIN),
  }));

  // A full page has thousands of obstacles, and hardly any of them is where the buttons could go.
  const reach = rectUnion(spots.map((spot) => ({ ...spot, ...actions })));
  const nearby = obstacles.filter((obstacle) => reach && rectsIntersect(obstacle, reach));
  const title = { ...target, height: Math.min(target.height, TITLE_HEIGHT) };
  const costs = spots.map((spot) => {
    const covered = (rect: Rect) => overlapArea({ ...spot, ...actions }, rect);
    const content = [target, ...nearby].reduce((sum, rect) => sum + covered(rect), 0);
    return content + covered(title) * TITLE_COST;
  });
  // The first one, when several are equally good.
  return spots[costs.indexOf(Math.min(...costs))] ?? null;
}

function overlapArea(a: Rect, b: Rect): number {
  const overlap = intersection(a, b);
  return overlap ? rectArea(overlap) : 0;
}

function isVisible(rect: Rect, viewport: Size): boolean {
  return rectsIntersect(rect, { x: 0, y: 0, ...viewport });
}
