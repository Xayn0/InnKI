/** Pure 2D geometry helpers for shape recognition, fitting and snapping. */
import { distance } from '../model/geometry';
import type { Point } from '../model/types';

/** Snapping tolerance for lines and arrow shafts near horizontal or vertical (radians). */
export const LINE_SNAP_RAD = (6 * Math.PI) / 180;
/** Snapping tolerance for rectangle and ellipse orientation near axis-aligned (radians). */
export const AXIS_SNAP_RAD = (10 * Math.PI) / 180;
/** Minimum minor/major ratio to snap a rectangle to a square or an ellipse to a circle. */
export const REGULAR_SNAP_RATIO = 0.86;

export interface Line2D {
  point: Point;
  /** Unit direction vector. */
  dir: Point;
}

/** Reads flat `[x, y, pressure, ...]` samples, dropping near-duplicates closer than `minStep`. */
export function extractPoints(flat: readonly number[], minStep: number): Point[] {
  const points: Point[] = [];
  const minStepSq = minStep * minStep;
  for (let i = 0; i + 2 < flat.length; i += 3) {
    const x = flat[i]!;
    const y = flat[i + 1]!;
    const prev = points.at(-1);
    if (!prev || (x - prev.x) ** 2 + (y - prev.y) ** 2 >= minStepSq) {
      points.push({ x, y });
    }
  }
  const count = Math.floor(flat.length / 3);
  if (count > 1) {
    const lastX = flat[(count - 1) * 3]!;
    const lastY = flat[(count - 1) * 3 + 1]!;
    const prev = points.at(-1);
    if (prev && (lastX !== prev.x || lastY !== prev.y)) {
      points.push({ x: lastX, y: lastY });
    }
  }
  return points;
}

export function pathLength(points: readonly Point[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    total += distance(points[i - 1]!, points[i]!);
  }
  return total;
}

/** Resamples a polyline to `count` evenly spaced points along arc length, keeping both ends exact. */
export function resample(points: readonly Point[], count: number): Point[] {
  if (points.length <= 1 || count <= 1) return points.slice();
  const total = pathLength(points);
  const first = points[0]!;
  const last = points.at(-1)!;
  if (total === 0) return Array.from({ length: count }, () => first);

  const out: Point[] = [first];
  const step = total / (count - 1);
  let target = step;
  let covered = 0;
  let segment = 1;
  while (out.length < count - 1 && segment < points.length) {
    const a = points[segment - 1]!;
    const b = points[segment]!;
    const len = distance(a, b);
    if (covered + len >= target && len > 0) {
      const t = (target - covered) / len;
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      target += step;
    } else {
      covered += len;
      segment += 1;
    }
  }
  while (out.length < count) out.push(last);
  return out;
}

/** Signed shoelace area of a closed polygon (positive for clockwise in y-down coordinates). */
export function signedArea(points: readonly Point[]): number {
  let sum = 0;
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i]!;
    const b = points[(i + 1) % points.length]!;
    sum += a.x * b.y - b.x * a.y;
  }
  return sum / 2;
}

export function centroid(points: readonly Point[]): Point {
  if (points.length === 0) return { x: 0, y: 0 };
  let x = 0;
  let y = 0;
  for (const point of points) {
    x += point.x;
    y += point.y;
  }
  return { x: x / points.length, y: y / points.length };
}

/** Net signed angle swept around `center` by a closed loop (radians, roughly ±2π for a simple loop). */
export function windingAngle(points: readonly Point[], center: Point): number {
  if (points.length < 3) return 0;
  let total = 0;
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i]!;
    const b = points[(i + 1) % points.length]!;
    const a1 = Math.atan2(a.y - center.y, a.x - center.x);
    const a2 = Math.atan2(b.y - center.y, b.x - center.x);
    total += normalizeAngle(a2 - a1);
  }
  return total;
}

/** Wraps an angle into (-π, π]. */
export function normalizeAngle(angle: number): number {
  let a = angle;
  while (a <= -Math.PI) a += 2 * Math.PI;
  while (a > Math.PI) a -= 2 * Math.PI;
  return a;
}

/** Andrew's monotone chain convex hull, without repeating the starting vertex. */
export function convexHull(points: readonly Point[]): Point[] {
  if (points.length <= 2) return points.slice();
  const sorted = points.toSorted((a, b) => a.x - b.x || a.y - b.y);
  const lower: Point[] = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower.at(-2)!, lower.at(-1)!, p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: Point[] = [];
  for (let i = sorted.length - 1; i >= 0; i -= 1) {
    const p = sorted[i]!;
    while (upper.length >= 2 && cross(upper.at(-2)!, upper.at(-1)!, p) <= 0) upper.pop();
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

export function cross(o: Point, a: Point, b: Point): number {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

/** Snaps `angle` to the nearest multiple of `step` when within `tolerance`. */
export function snapAngle(angle: number, step: number, tolerance: number): number {
  const nearest = Math.round(angle / step) * step;
  return Math.abs(angle - nearest) <= tolerance ? nearest : angle;
}

/** Projects `to` onto a horizontal or vertical line through `from` when within `tolerance`. */
export function snapEndToAxis(from: Point, to: Point, tolerance: number): Point {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy);
  if (len === 0) return to;
  const angle = Math.atan2(dy, dx);
  const snapped = snapAngle(angle, Math.PI / 2, tolerance);
  if (snapped === angle) return to;
  return {
    x: from.x + Math.round(Math.cos(snapped)) * Math.abs(dx),
    y: from.y + Math.round(Math.sin(snapped)) * Math.abs(dy),
  };
}

/** Corners of a rotated rectangle in world space: top-left, top-right, bottom-right, bottom-left. */
export function rectangleCorners(
  center: Point,
  width: number,
  height: number,
  rotation: number,
): [Point, Point, Point, Point] {
  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);
  const hw = width / 2;
  const hh = height / 2;
  const corner = (sx: number, sy: number): Point => ({
    x: center.x + sx * hw * cos - sy * hh * sin,
    y: center.y + sx * hw * sin + sy * hh * cos,
  });
  return [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
}

/** Orthogonal least-squares line through `points` (principal eigenvector of covariance). */
export function fitLine(points: readonly Point[]): Line2D | null {
  if (points.length < 2) return null;
  const center = centroid(points);
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (const p of points) {
    const dx = p.x - center.x;
    const dy = p.y - center.y;
    sxx += dx * dx;
    sxy += dx * dy;
    syy += dy * dy;
  }
  if (sxx + syy === 0) return null;
  const angle = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  return { point: center, dir: { x: Math.cos(angle), y: Math.sin(angle) } };
}

export function intersectLines(a: Line2D, b: Line2D): Point | null {
  const denom = a.dir.x * b.dir.y - a.dir.y * b.dir.x;
  if (Math.abs(denom) < 1e-6) return null;
  const dx = b.point.x - a.point.x;
  const dy = b.point.y - a.point.y;
  const t = (dx * b.dir.y - dy * b.dir.x) / denom;
  return { x: a.point.x + t * a.dir.x, y: a.point.y + t * a.dir.y };
}

/** First-order geometric (Sampson) distance from `point` to a rotated ellipse boundary. */
export function ellipseDistance(
  point: Point,
  center: Point,
  rx: number,
  ry: number,
  cos: number,
  sin: number,
): number {
  const dx = point.x - center.x;
  const dy = point.y - center.y;
  const u = dx * cos + dy * sin;
  const v = -dx * sin + dy * cos;
  const nx = u / rx;
  const ny = v / ry;
  const r = Math.hypot(nx, ny);
  if (r < 1e-6) return Math.min(rx, ry);
  const gx = u / (rx * rx);
  const gy = v / (ry * ry);
  const grad = Math.hypot(gx, gy);
  if (grad < 1e-9) return Math.min(rx, ry);
  return Math.abs(r - 1) * (r / grad);
}

export function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = values.toSorted((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}
