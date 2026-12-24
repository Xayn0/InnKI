/** Fits a triangle from the largest hull triple, refines its sides by line fitting, and levels near-axis edges. */
import { clamp } from '@/shared/lib/clamp';
import { distance, distanceToSegment } from '../model/geometry';
import type { Point } from '../model/types';
import { cornersVisited, MAX_POLY_RMS, polygonRms, type Candidate } from './fit';
import { centroid, LINE_SNAP_RAD, principalAngle, snapAngle } from './geometry';

/** Rejects needle-thin spikes (since angles sum to 180°, this also caps the largest angle at 144°). */
const MIN_TRI_ANGLE_RAD = (18 * Math.PI) / 180;
/** Every vertex must be approached within this share of its shorter adjacent side. */
const MAX_TRI_CORNER_DIST = 0.2;
/** Exclude rounded corners within 12% of each side when fitting straight side lines. */
const CORNER_TRIM_SHARE = 0.12;
/** Guard against wildly shifted intersections when two side fits are nearly parallel. */
const MAX_VERTEX_SHIFT = 0.25;

type Triple = [Point, Point, Point];
interface Line2D {
  point: Point;
  dir: Point;
}

export function fitTriangle(
  loop: readonly Point[],
  hull: readonly Point[],
  scale: number,
): Candidate | null {
  const initial = largestHullTriangle(hull);
  if (!initial) return null;

  const refined = refineVertices(loop, initial, scale);
  const [v0, v1, v2] = refined;
  const s01 = distance(v0, v1);
  const s12 = distance(v1, v2);
  const s20 = distance(v2, v0);

  if (
    interiorAngle(v2, v0, v1) < MIN_TRI_ANGLE_RAD ||
    interiorAngle(v0, v1, v2) < MIN_TRI_ANGLE_RAD ||
    interiorAngle(v1, v2, v0) < MIN_TRI_ANGLE_RAD
  ) {
    return null;
  }

  const rms = polygonRms(loop, refined, scale);
  if (rms > MAX_POLY_RMS) return null;

  const adjacentMin: [number, number, number] = [
    Math.min(s01, s20),
    Math.min(s01, s12),
    Math.min(s12, s20),
  ];
  if (!cornersVisited(loop, refined, (i) => MAX_TRI_CORNER_DIST * (adjacentMin[i] ?? 0))) {
    return null;
  }

  return { shape: { kind: 'triangle', vertices: snapEdges(refined) }, rms };
}

function largestHullTriangle(hull: readonly Point[]): Triple | null {
  let best: Triple | null = null;
  let bestArea = 0;
  for (let i = 0; i < hull.length; i += 1) {
    const a = hull[i];
    if (!a) continue;
    for (let j = i + 1; j < hull.length; j += 1) {
      const b = hull[j];
      if (!b) continue;
      for (let k = j + 1; k < hull.length; k += 1) {
        const c = hull[k];
        if (!c) continue;
        const area = Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) / 2;
        if (area > bestArea) {
          bestArea = area;
          best = [a, b, c];
        }
      }
    }
  }
  return bestArea > 0 ? best : null;
}

/** Refines hull vertices by fitting orthogonal least-squares lines to the three sides. */
function refineVertices(loop: readonly Point[], [v0, v1, v2]: Triple, scale: number): Triple {
  const b0: Point[] = [];
  const b1: Point[] = [];
  const b2: Point[] = [];
  const l01 = distance(v0, v1);
  const l12 = distance(v1, v2);
  const l20 = distance(v2, v0);
  const isMidEdge = (p: Point, a: Point, b: Point, len: number) =>
    distance(p, a) > CORNER_TRIM_SHARE * len && distance(p, b) > CORNER_TRIM_SHARE * len;

  for (const p of loop) {
    const d0 = distanceToSegment(p, v0, v1);
    const d1 = distanceToSegment(p, v1, v2);
    const d2 = distanceToSegment(p, v2, v0);
    if (d0 <= d1 && d0 <= d2) {
      if (isMidEdge(p, v0, v1, l01)) b0.push(p);
    } else if (d1 <= d2) {
      if (isMidEdge(p, v1, v2, l12)) b1.push(p);
    } else if (isMidEdge(p, v2, v0, l20)) {
      b2.push(p);
    }
  }

  const line0 = fitLine(b0);
  const line1 = fitLine(b1);
  const line2 = fitLine(b2);
  if (!line0 || !line1 || !line2) return [v0, v1, v2];

  const maxShift = MAX_VERTEX_SHIFT * scale;
  const pick = (candidate: Point | null, fallback: Point) =>
    candidate && distance(candidate, fallback) <= maxShift ? candidate : fallback;
  return [
    pick(intersectLines(line2, line0), v0),
    pick(intersectLines(line0, line1), v1),
    pick(intersectLines(line1, line2), v2),
  ];
}

function fitLine(points: readonly Point[]): Line2D | null {
  const angle = principalAngle(points);
  if (angle === null) return null;
  return { point: centroid(points), dir: { x: Math.cos(angle), y: Math.sin(angle) } };
}

function intersectLines(a: Line2D, b: Line2D): Point | null {
  const denom = a.dir.x * b.dir.y - a.dir.y * b.dir.x;
  if (Math.abs(denom) < 1e-6) return null;
  const t = ((b.point.x - a.point.x) * b.dir.y - (b.point.y - a.point.y) * b.dir.x) / denom;
  return { x: a.point.x + t * a.dir.x, y: a.point.y + t * a.dir.y };
}

/** Levels any triangle edge within `LINE_SNAP_RAD` of horizontal or vertical. */
function snapEdges([v0, v1, v2]: Triple): Triple {
  const out: Triple = [{ ...v0 }, { ...v1 }, { ...v2 }];
  const pairs: Array<[Point, Point]> = [
    [out[0], out[1]],
    [out[1], out[2]],
    [out[2], out[0]],
  ];
  for (const [a, b] of pairs) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    if (dx === 0 && dy === 0) continue;
    const angle = Math.atan2(dy, dx);
    const snapped = snapAngle(angle, Math.PI / 2, LINE_SNAP_RAD);
    if (snapped === angle) continue;
    if (Math.abs(Math.sin(snapped)) < 0.5) {
      a.y = b.y = (a.y + b.y) / 2;
    } else {
      a.x = b.x = (a.x + b.x) / 2;
    }
  }
  return out;
}

function interiorAngle(prev: Point, curr: Point, next: Point): number {
  const ax = prev.x - curr.x;
  const ay = prev.y - curr.y;
  const bx = next.x - curr.x;
  const by = next.y - curr.y;
  const denom = Math.hypot(ax, ay) * Math.hypot(bx, by);
  return denom === 0 ? 0 : Math.acos(clamp((ax * bx + ay * by) / denom, -1, 1));
}
