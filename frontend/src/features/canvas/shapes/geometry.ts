import { distance } from '../model/geometry';
import { forEachSample } from '../model/stroke';
import type { Point } from '../model/types';

export const LINE_SNAP_RAD = (6 * Math.PI) / 180;

export const AXIS_SNAP_RAD = (10 * Math.PI) / 180;

export const REGULAR_SNAP_RATIO = 0.86;

export interface ProjectedBounds {
  minU: number;
  maxU: number;
  minV: number;
  maxV: number;
  cos: number;
  sin: number;
}

export function extractPoints(flat: readonly number[], minStep: number): Point[] {
  const points: Point[] = [];
  const minStepSq = minStep * minStep;
  let lastX = 0;
  let lastY = 0;
  forEachSample(flat, (x, y) => {
    const prev = points.at(-1);
    if (!prev || (x - prev.x) ** 2 + (y - prev.y) ** 2 >= minStepSq) points.push({ x, y });
    lastX = x;
    lastY = y;
  });
  const tail = points.at(-1);
  if (tail && (lastX !== tail.x || lastY !== tail.y)) points.push({ x: lastX, y: lastY });
  return points;
}

export function pathLength(points: readonly Point[]): number {
  let total = 0;
  let prev: Point | undefined;
  for (const curr of points) {
    if (prev) total += distance(prev, curr);
    prev = curr;
  }
  return total;
}

export function resample(points: readonly Point[], count: number): Point[] {
  const first = points[0];
  const last = points.at(-1);
  if (!first || !last || points.length <= 1 || count <= 1) return points.slice();
  const total = pathLength(points);
  if (total === 0) return Array.from({ length: count }, () => first);

  const out: Point[] = [first];
  const step = total / (count - 1);
  let target = step;
  let covered = 0;
  let prev = first;
  for (let i = 1; i < points.length && out.length < count - 1; i += 1) {
    const curr = points[i];
    if (!curr) continue;
    const len = distance(prev, curr);
    while (out.length < count - 1 && len > 0 && covered + len >= target) {
      const t = (target - covered) / len;
      out.push({ x: prev.x + (curr.x - prev.x) * t, y: prev.y + (curr.y - prev.y) * t });
      target += step;
    }
    covered += len;
    prev = curr;
  }
  while (out.length < count) out.push(last);
  return out;
}

export function forEachEdge(
  points: readonly Point[],
  visit: (a: Point, b: Point, index: number) => void,
): void {
  const first = points[0];
  if (!first || points.length < 2) return;
  let prev = first;
  for (let i = 1; i < points.length; i += 1) {
    const curr = points[i];
    if (!curr) continue;
    visit(prev, curr, i - 1);
    prev = curr;
  }
  visit(prev, first, points.length - 1);
}

export function signedArea(points: readonly Point[]): number {
  let sum = 0;
  forEachEdge(points, (a, b) => {
    sum += a.x * b.y - b.x * a.y;
  });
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

export function normalizeAngle(angle: number): number {
  let a = angle;
  while (a <= -Math.PI) a += 2 * Math.PI;
  while (a > Math.PI) a -= 2 * Math.PI;
  return a;
}

export function convexHull(points: readonly Point[]): Point[] {
  if (points.length <= 2) return points.slice();
  const sorted = points.toSorted((a, b) => a.x - b.x || a.y - b.y);
  const build = (ordered: readonly Point[]): Point[] => {
    const chain: Point[] = [];
    for (const p of ordered) {
      while (chain.length >= 2) {
        const o = chain.at(-2);
        const a = chain.at(-1);
        if (!o || !a || (a.x - o.x) * (p.y - o.y) - (a.y - o.y) * (p.x - o.x) > 0) break;
        chain.pop();
      }
      chain.push(p);
    }
    chain.pop();
    return chain;
  };
  return build(sorted).concat(build(sorted.toReversed()));
}

export function snapAngle(angle: number, step: number, tolerance: number): number {
  const nearest = Math.round(angle / step) * step;
  return Math.abs(angle - nearest) <= tolerance ? nearest : angle;
}

export function snapEndToAxis(from: Point, to: Point, tolerance: number): Point {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (dx === 0 && dy === 0) return to;
  const angle = Math.atan2(dy, dx);
  const snapped = snapAngle(angle, Math.PI / 2, tolerance);
  if (snapped === angle) return to;
  return {
    x: from.x + Math.round(Math.cos(snapped)) * Math.abs(dx),
    y: from.y + Math.round(Math.sin(snapped)) * Math.abs(dy),
  };
}

export function normalizeAxisRotation(
  rotation: number,
  a: number,
  b: number,
): { a: number; b: number; rotation: number } {
  const norm = normalizeAngle(rotation);
  if (Math.abs(Math.abs(norm) - Math.PI / 2) < 1e-6) return { a: b, b: a, rotation: 0 };
  if (Math.abs(Math.abs(norm) - Math.PI) < 1e-6) return { a, b, rotation: 0 };
  return { a, b, rotation: norm };
}

export function snapRegular(a: number, b: number): [number, number] {
  if (Math.min(a, b) / Math.max(a, b) < REGULAR_SNAP_RATIO) return [a, b];
  const avg = (a + b) / 2;
  return [avg, avg];
}

export function projectBounds(points: readonly Point[], angle: number): ProjectedBounds {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  for (const p of points) {
    const u = p.x * cos + p.y * sin;
    const v = -p.x * sin + p.y * cos;
    if (u < minU) minU = u;
    if (u > maxU) maxU = u;
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
  }
  return { minU, maxU, minV, maxV, cos, sin };
}

export function unrotate(u: number, v: number, cos: number, sin: number): Point {
  return { x: u * cos - v * sin, y: u * sin + v * cos };
}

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
  const corner = (sx: number, sy: number): Point => {
    const offset = unrotate(sx * hw, sy * hh, cos, sin);
    return { x: center.x + offset.x, y: center.y + offset.y };
  };
  return [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
}

export function principalAngle(points: readonly Point[]): number | null {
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
  return sxx + syy === 0 ? null : 0.5 * Math.atan2(2 * sxy, sxx - syy);
}
