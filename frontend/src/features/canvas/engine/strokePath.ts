import { nextTask } from '@/shared/lib/nextTask';
import { smoothClosedCurve } from '../model/curve';
import { inkOutline, strokeOutline, type StrokeStyle } from '../model/stroke';
import type { Point, StrokeElement } from '../model/types';

const pathByPoints = new WeakMap<readonly number[], Path2D>();

export function strokePath(stroke: StrokeElement): Path2D {
  let path = pathByPoints.get(stroke.points);
  if (!path) {
    path = smoothClosedPath(inkOutline(stroke));
    pathByPoints.set(stroke.points, path);
  }
  return path;
}

const SLICE_MS = 10;

export async function prepareStrokePaths(strokes: Iterable<StrokeElement>): Promise<void> {
  let sliceEnd = performance.now() + SLICE_MS;
  for (const stroke of strokes) {
    strokePath(stroke);
    if (performance.now() < sliceEnd) continue;
    await nextTask();
    sliceEnd = performance.now() + SLICE_MS;
  }
}

export function outlinePath(points: readonly number[], style: StrokeStyle): Path2D {
  return smoothClosedPath(strokeOutline(points, style));
}

function smoothClosedPath(polygon: readonly Point[]): Path2D {
  const path = new Path2D();
  const curve = smoothClosedCurve(polygon);
  if (!curve) return path;
  path.moveTo(curve.start.x, curve.start.y);
  for (const { control, end } of curve.segments) {
    path.quadraticCurveTo(control.x, control.y, end.x, end.y);
  }
  path.closePath();
  return path;
}
