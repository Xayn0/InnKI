/** Shared fit-error limits, distance metrics and candidate selection for closed shapes. */
import { distance, distanceToSegment } from '../model/geometry';
import type { Point } from '../model/types';
import { forEachEdge } from './geometry';
import type { CleanShape } from './types';

/** Fit-error limits normalized by `sqrt(loopArea)`. Ellipses are stricter so blobs stay ink. */
export const MAX_ELLIPSE_RMS = 0.058;
export const MAX_POLY_RMS = 0.068;
/** Hand-drawn boxes often have rounded corners; prefer a polygon when it fits nearly as well. */
const POLYGON_TIE_BIAS = 1.12;

export interface Candidate {
  shape: CleanShape;
  rms: number;
}

export function polygonRms(
  loop: readonly Point[],
  vertices: readonly Point[],
  scale: number,
): number {
  let sumSq = 0;
  for (const p of loop) {
    let best = Infinity;
    forEachEdge(vertices, (a, b) => {
      const d = distanceToSegment(p, a, b);
      if (d < best) best = d;
    });
    sumSq += best * best;
  }
  return Math.sqrt(sumSq / loop.length) / scale;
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
  const r = Math.hypot(u / rx, v / ry);
  if (r < 1e-6) return Math.min(rx, ry);
  const grad = Math.hypot(u / (rx * rx), v / (ry * ry));
  return grad < 1e-9 ? Math.min(rx, ry) : Math.abs(r - 1) * (r / grad);
}

/** Every polygon corner must be approached closely (separates polygons from circles and D-shapes). */
export function cornersVisited(
  loop: readonly Point[],
  corners: readonly Point[],
  maxDistAt: (index: number) => number,
): boolean {
  return corners.every((corner, index) => {
    const limit = maxDistAt(index);
    return loop.some((p) => distance(p, corner) <= limit);
  });
}

export function pickBest(
  ellipse: Candidate | null,
  rectangle: Candidate | null,
  triangle: Candidate | null,
): CleanShape | null {
  const polygon =
    rectangle && triangle
      ? rectangle.rms <= triangle.rms
        ? rectangle
        : triangle
      : (rectangle ?? triangle);
  if (polygon && ellipse) {
    return polygon.rms <= ellipse.rms * POLYGON_TIE_BIAS ? polygon.shape : ellipse.shape;
  }
  return polygon?.shape ?? ellipse?.shape ?? null;
}
