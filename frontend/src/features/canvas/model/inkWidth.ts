/**
 * How thick the ink of a stroke is on the paper. The size of the pen is only a part of the answer: the
 * line also depends on the pressure or, with a mouse or a finger, on the speed. Pure.
 */
import { distance } from './geometry';
import { forEachSample, PEN_THINNING, strokeOutline } from './stroke';
import type { Point, StrokeElement } from './types';

/** The average thickness of the line that is painted, in world units. */
export function inkWidth(stroke: StrokeElement): number {
  const path: Point[] = [];
  forEachSample(stroke.points, (x, y) => path.push({ x, y }));
  const length = path.reduce(
    (sum, point, index) => sum + distance(path[index - 1] ?? point, point),
    0,
  );
  // The area is that of a band as long as the path, plus a round end that is split between both ends:
  // area = length * width + PI / 4 * width ** 2
  const area = signedArea(strokeOutline(stroke.points, stroke));
  return (2 / Math.PI) * (Math.sqrt(length ** 2 + Math.PI * area) - length);
}

/** The constant pressure that draws a line of this width with a pen of this size, from 0 to 1. */
export function pressureFor(width: number, size: number): number {
  const pressure = 0.5 + (width / size - 1) / (2 * PEN_THINNING);
  return Math.min(1, Math.max(0, pressure));
}

/** With this sign, a band has the area of its length times its width also where it crosses itself. */
function signedArea(outline: readonly Point[]): number {
  const doubled = outline.reduce((sum, { x, y }, index) => {
    const before = outline.at(index - 1) ?? { x, y };
    return sum + before.x * y - x * before.y;
  }, 0);
  return Math.abs(doubled) / 2;
}
