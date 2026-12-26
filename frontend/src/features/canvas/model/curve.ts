import type { Point } from './types';

export interface ClosedCurve {
  start: Point;

  segments: Array<{ control: Point; end: Point }>;
}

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
