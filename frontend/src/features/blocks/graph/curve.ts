/** Cubic Bézier curves: the shape of every graph edge. */
import type { Point } from '@/features/canvas/model/types';

/** Start, two control points, end. */
export type Curve = readonly [Point, Point, Point, Point];

/** A line from a to b whose middle is pushed sideways by `bend` (to the left when positive). */
export function bentLine(a: Point, b: Point, bend: number): Curve {
  const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  // The middle of a cubic curve moves by 3/4 of what its control points move.
  const side = {
    x: ((b.y - a.y) / length) * bend * (4 / 3),
    y: ((a.x - b.x) / length) * bend * (4 / 3),
  };
  const control = (t: number) => {
    const point = mix(a, b, t);
    return { x: point.x + side.x, y: point.y + side.y };
  };
  return [a, control(0.3), control(0.7), b];
}

export function pointAt(curve: Curve, t: number): Point {
  return blossom(curve, t, t, t);
}

/** The part of the curve between two parameters. */
export function subcurve(curve: Curve, from: number, to: number): Curve {
  return [
    blossom(curve, from, from, from),
    blossom(curve, from, from, to),
    blossom(curve, from, to, to),
    blossom(curve, to, to, to),
  ];
}

export function samplePoints(curve: Curve, steps: number): Point[] {
  return Array.from({ length: steps + 1 }, (_, index) => pointAt(curve, index / steps));
}

export function toPath([start, a, b, end]: Curve): string {
  return `M${format(start)} C${format(a)} ${format(b)} ${format(end)}`;
}

function format({ x, y }: Point): string {
  return `${x.toFixed(1)},${y.toFixed(1)}`;
}

/** De Casteljau's construction with one parameter per level; equal ones give a curve point. */
function blossom([p0, p1, p2, p3]: Curve, u: number, v: number, w: number): Point {
  const a = mix(p0, p1, u);
  const b = mix(p1, p2, u);
  const c = mix(p2, p3, u);
  return mix(mix(a, b, v), mix(b, c, v), w);
}

function mix(a: Point, b: Point, t: number): Point {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}
