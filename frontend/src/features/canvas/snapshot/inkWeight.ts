/**
 * Makes thin ink bold enough for the AI to read. In a picture of a whole screen, the line of a fine
 * pen is little more than a pixel wide and gray at its edges, and a dot such as the one of a
 * multiplication almost disappears. Pure.
 */
import type { Size, StrokeElement } from '../model/types';

/** Wide enough to stay dark when the vision model scales the picture. */
const MIN_LINE_PX = 3;
/** Small letters keep a finer line, or their loops would fill with ink. */
const MAX_SHARE_OF_LETTER = 0.09;
/** A dot has no length that would make it visible. */
const MIN_DOT_PX = 5;
/** With usual pressure, a line gets about this share of its nominal size. */
const TYPICAL_WIDTH = 0.8;

/** By how many pixels to widen a stroke. Zero when it is bold enough. */
export function extraInkPx(stroke: Size & Pick<StrokeElement, 'size'>, scale: number): number {
  const width = stroke.size * TYPICAL_WIDTH * scale;
  const extent = Math.max(stroke.width, stroke.height);
  const isDot = extent < stroke.size * 2.5;
  const target = isDot ? MIN_DOT_PX : Math.min(MIN_LINE_PX, extent * scale * MAX_SHARE_OF_LETTER);
  return Math.max(0, target - width);
}
