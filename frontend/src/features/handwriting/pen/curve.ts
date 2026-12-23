/** Turns the few points of a pen line into a smooth curve. */
import type { Point } from '@/features/canvas/model/types';
import type { PenPoint } from './line';

/** Samples may turn by about this much (in radians) before the curve looks like a polygon. */
const TURN_PER_SAMPLE = 0.42;
const MAX_SAMPLES_PER_SEGMENT = 12;

/** Points along the line, at most `maxStep` apart. */
export function sampleCurve(points: readonly PenPoint[], maxStep: number): Point[] {
  const [first] = points;
  if (!first) return [];
  const samples: Point[] = [{ x: first.x, y: first.y }];
  points.slice(1).forEach((end, index) => {
    // `index` counts from the second point, so it is the position of the segment's start.
    const start = points[index]!;
    const before = start.corner ? undefined : points[index - 1];
    const after = end.corner ? undefined : points[index + 2];
    addSegment(samples, before, start, end, after, maxStep);
  });
  return samples;
}

/** Adds the curve from `start` to `end`, without `start` itself. */
function addSegment(
  samples: Point[],
  before: Point | undefined,
  start: Point,
  end: Point,
  after: Point | undefined,
  maxStep: number,
): void {
  // At the ends of a curve, the control point halfway to the other one gives a plain arc.
  let a = before ? controlPoint(before, start, end) : undefined;
  let b = after ? controlPoint(after, end, start) : undefined;
  a ??= b ? middle(start, b) : middle(start, end);
  b ??= middle(end, a);

  const length = lengthBetween(start, a) + lengthBetween(a, b) + lengthBetween(b, end);
  const turn = turnBetween(start, a, b) + turnBetween(a, b, end);
  const steps = Math.min(
    MAX_SAMPLES_PER_SEGMENT,
    Math.max(1, Math.ceil(length / maxStep), Math.ceil(turn / TURN_PER_SAMPLE)),
  );
  for (let step = 1; step <= steps; step += 1) samples.push(bezier(start, a, b, end, step / steps));
}

/**
 * The control point next to `point` on the way to `next`, for a centripetal Catmull-Rom spline.
 * Unlike the usual uniform one, it makes no loops where the points are unevenly spaced.
 */
function controlPoint(previous: Point, point: Point, next: Point): Point {
  const d1 = Math.sqrt(lengthBetween(previous, point));
  const d2 = Math.sqrt(lengthBetween(point, next));
  if (d1 === 0 || d2 === 0) return point;
  const weight = 2 * d1 * d1 + 3 * d1 * d2 + d2 * d2;
  const total = 3 * d1 * (d1 + d2);
  return {
    x: (d1 * d1 * next.x - d2 * d2 * previous.x + weight * point.x) / total,
    y: (d1 * d1 * next.y - d2 * d2 * previous.y + weight * point.y) / total,
  };
}

function bezier(start: Point, a: Point, b: Point, end: Point, t: number): Point {
  const s = 1 - t;
  const w0 = s * s * s;
  const w1 = 3 * s * s * t;
  const w2 = 3 * s * t * t;
  const w3 = t * t * t;
  return {
    x: w0 * start.x + w1 * a.x + w2 * b.x + w3 * end.x,
    y: w0 * start.y + w1 * a.y + w2 * b.y + w3 * end.y,
  };
}

/** By how much a path a-b-c changes its direction, in radians. */
export function turnBetween(a: Point, b: Point, c: Point): number {
  const x1 = b.x - a.x;
  const y1 = b.y - a.y;
  const x2 = c.x - b.x;
  const y2 = c.y - b.y;
  return Math.abs(Math.atan2(x1 * y2 - y1 * x2, x1 * x2 + y1 * y2));
}

/** Math.hypot is several times slower, which shows for the thousands of letters on a page. */
export function lengthBetween(a: Point, b: Point): number {
  const x = b.x - a.x;
  const y = b.y - a.y;
  return Math.sqrt(x * x + y * y);
}

function middle(a: Point, b: Point): Point {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}
