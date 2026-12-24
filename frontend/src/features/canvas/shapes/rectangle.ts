/** Fits a rotated or axis-aligned rectangle (snapping near-squares to exact squares). */
import type { Point } from '../model/types';
import { cornersVisited, MAX_POLY_RMS, polygonRms, type Candidate } from './fit';
import {
  AXIS_SNAP_RAD,
  forEachEdge,
  normalizeAxisRotation,
  projectBounds,
  rectangleCorners,
  snapAngle,
  snapRegular,
  unrotate,
} from './geometry';

/** Every corner must be approached within this share of the shorter side (excludes circles / D-shapes). */
const MAX_RECT_CORNER_DIST = 0.155;

export function fitRectangle(
  loop: readonly Point[],
  hull: readonly Point[],
  scale: number,
): Candidate | null {
  const angle = snapAngle(bestOrientation(loop, hull), Math.PI / 2, AXIS_SNAP_RAD);
  const { minU, maxU, minV, maxV, cos, sin } = projectBounds(loop, angle);

  // Refine each side by the median of points closest to it, resisting single-bump wobble.
  const left: number[] = [];
  const right: number[] = [];
  const top: number[] = [];
  const bottom: number[] = [];
  for (const p of loop) {
    const u = p.x * cos + p.y * sin;
    const v = -p.x * sin + p.y * cos;
    const dl = u - minU;
    const dr = maxU - u;
    const dt = v - minV;
    const db = maxV - v;
    const nearest = Math.min(dl, dr, dt, db);
    if (nearest === dl) left.push(u);
    else if (nearest === dr) right.push(u);
    else if (nearest === dt) top.push(v);
    else bottom.push(v);
  }
  if (left.length < 2 || right.length < 2 || top.length < 2 || bottom.length < 2) return null;

  const u0 = median(left);
  const u1 = median(right);
  const v0 = median(top);
  const v1 = median(bottom);
  const width = u1 - u0;
  const height = v1 - v0;
  const minSide = Math.min(width, height);
  if (minSide <= 0) return null;

  const center = unrotate((u0 + u1) / 2, (v0 + v1) / 2, cos, sin);
  const corners = rectangleCorners(center, width, height, angle);
  const rms = polygonRms(loop, corners, scale);
  if (rms > MAX_POLY_RMS) return null;
  if (!cornersVisited(loop, corners, () => MAX_RECT_CORNER_DIST * minSide)) return null;

  const oriented = normalizeAxisRotation(angle, width, height);
  const [finalW, finalH] = snapRegular(oriented.a, oriented.b);
  return {
    shape: {
      kind: 'rectangle',
      center,
      width: finalW,
      height: finalH,
      rotation: oriented.rotation,
    },
    rms,
  };
}

/** Tests each convex-hull edge angle (plus 0°) and returns the one with lowest box-boundary RMS. */
function bestOrientation(loop: readonly Point[], hull: readonly Point[]): number {
  const angles = [0];
  forEachEdge(hull, (a, b) => angles.push(Math.atan2(b.y - a.y, b.x - a.x)));

  let bestAngle = 0;
  let bestSumSq = Infinity;
  for (const angle of angles) {
    const { minU, maxU, minV, maxV, cos, sin } = projectBounds(loop, angle);
    let sumSq = 0;
    for (const p of loop) {
      const u = p.x * cos + p.y * sin;
      const v = -p.x * sin + p.y * cos;
      const d = Math.min(u - minU, maxU - u, v - minV, maxV - v);
      sumSq += d * d;
    }
    if (sumSq < bestSumSq) {
      bestSumSq = sumSq;
      bestAngle = angle;
    }
  }
  return bestAngle;
}

function median(values: readonly number[]): number {
  const sorted = values.toSorted((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const hi = sorted[mid] ?? 0;
  const lo = sorted[mid - 1] ?? hi;
  return sorted.length % 2 === 1 ? hi : (lo + hi) / 2;
}
