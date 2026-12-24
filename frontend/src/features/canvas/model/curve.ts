/** The curve that a stroke's outline is painted as, on a canvas and anywhere else. Pure. */
import type { Point } from './types';

export interface ClosedCurve {
  start: Point;
  /** Quadratic Bézier segments, one after the other. The last one ends at the start. */
  segments: Array<{ control: Point; end: Point }>;
}

/** Curves through the midpoints of the polygon's edges, which rounds off its corners. */
export function smoothClosedCurve(polygon: readonly Point[]): ClosedCurve | null {
  const first = polygon[0];
  const last = polygon.at(-1);
  if (!first || !last) return null;
  return {
    start: midpoint(last, first),
    segments: polygon.map((control, index) => ({
      control,
      end: midpoint(control, polygon[index + 1] ?? first),
    })),
  };
}

function midpoint(a: Point, b: Point): Point {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}
