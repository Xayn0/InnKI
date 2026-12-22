/** Fillable Path2D shapes for strokes, cached because computing an outline is the slow part. */
import { strokeOutline, type StrokeStyle } from '../model/stroke';
import type { Point, StrokeElement } from '../model/types';

/**
 * Keyed by the points array rather than the element: both are immutable, but a moved or
 * duplicated stroke is a new element that shares its points, and so reuses its path.
 */
const pathByPoints = new WeakMap<readonly number[], Path2D>();

/** The stroke's shape, relative to the element's position. */
export function strokePath(stroke: StrokeElement): Path2D {
  let path = pathByPoints.get(stroke.points);
  if (!path) {
    path = outlinePath(stroke.points, stroke);
    pathByPoints.set(stroke.points, path);
  }
  return path;
}

/** Uncached version for the stroke that is being drawn. */
export function outlinePath(points: readonly number[], style: StrokeStyle): Path2D {
  return smoothClosedPath(strokeOutline(points, style));
}

/** Curves through the midpoints of the polygon's edges, which rounds off its corners. */
function smoothClosedPath(polygon: readonly Point[]): Path2D {
  const path = new Path2D();
  const last = polygon.at(-1);
  const first = polygon[0];
  if (!first || !last) return path;
  const start = midpoint(last, first);
  path.moveTo(start.x, start.y);
  polygon.forEach((corner, index) => {
    const end = midpoint(corner, polygon[index + 1] ?? first);
    path.quadraticCurveTo(corner.x, corner.y, end.x, end.y);
  });
  path.closePath();
  return path;
}

function midpoint(a: Point, b: Point): Point {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}
