import { rectUnion, type CanvasElement, type Point } from '@/features/canvas';
import { round } from './units';

/** Moves elements together, so that the top left corner of all of them is at `corner`. */
export function moveTo(elements: readonly CanvasElement[], corner: Point): CanvasElement[] {
  const bounds = rectUnion(elements);
  if (!bounds) return [];
  return elements.map((element) => ({
    ...element,
    x: round(element.x - bounds.x + corner.x),
    y: round(element.y - bounds.y + corner.y),
  }));
}
