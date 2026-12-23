/** Written pieces and how to put them together. All lengths are world units. */
import type { Point } from '@/features/canvas/model/types';
import { mapLine, type PenLine } from '../pen/line';

/**
 * Something written, from a single letter to a whole table. Its origin is where the writing starts,
 * on the baseline, and y points down, so whatever stands on the line has a negative y.
 */
export interface Box {
  lines: PenLine[];
  width: number;
  /** How far it reaches above the baseline. */
  ascent: number;
  /** How far it reaches below the baseline. */
  descent: number;
}

/** Part of a larger box, with the position of its origin in there. */
export interface Placed {
  box: Box;
  x: number;
  y: number;
}

export const EMPTY_BOX: Box = { lines: [], width: 0, ascent: 0, descent: 0 };

export function moveLines(lines: PenLine[], { x, y }: Point): PenLine[] {
  if (x === 0 && y === 0) return lines;
  return lines.map((line) => mapLine(line, (point) => ({ x: point.x + x, y: point.y + y })));
}

/** One box from several. It is as wide as its parts reach, unless a width is given. */
export function combine(parts: readonly Placed[], width?: number): Box {
  const extent = (reach: (part: Placed) => number) =>
    parts.reduce((most, part) => Math.max(most, reach(part)), 0);
  return {
    lines: parts.flatMap(({ box, x, y }) => moveLines(box.lines, { x, y })),
    width: width ?? extent(({ box, x }) => x + box.width),
    ascent: extent(({ box, y }) => box.ascent - y),
    descent: extent(({ box, y }) => box.descent + y),
  };
}

/** Lines that are given in the coordinates of the box they are added to. */
export function lineArt(lines: readonly PenLine[]): Placed {
  const points = lines.flatMap((line) => line.points);
  const ys = points.map((point) => point.y);
  const box = {
    lines: [...lines],
    width: Math.max(0, ...points.map((point) => point.x)),
    ascent: Math.max(0, -Math.min(0, ...ys)),
    descent: Math.max(0, ...ys),
  };
  return { box, x: 0, y: 0 };
}

export function scaleBox(box: Box, x: number, y = x): Box {
  return {
    lines: box.lines.map((line) => mapLine(line, (point) => ({ x: point.x * x, y: point.y * y }))),
    width: box.width * x,
    ascent: box.ascent * y,
    descent: box.descent * y,
  };
}
