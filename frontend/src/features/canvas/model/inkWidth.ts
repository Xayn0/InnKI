import { distance } from './geometry';
import { forEachSample, PEN_THINNING, strokeOutline } from './stroke';
import type { Point, StrokeElement } from './types';

export function inkWidth(stroke: StrokeElement): number {
  const path: Point[] = [];
  forEachSample(stroke.points, (x, y) => path.push({ x, y }));
  const length = path.reduce(
    (sum, point, index) => sum + distance(path[index - 1] ?? point, point),
    0,
  );

  const area = signedArea(strokeOutline(stroke.points, stroke));
  return (2 / Math.PI) * (Math.sqrt(length ** 2 + Math.PI * area) - length);
}

export function pressureFor(width: number, size: number): number {
  const pressure = 0.5 + (width / size - 1) / (2 * PEN_THINNING);
  return Math.min(1, Math.max(0, pressure));
}

function signedArea(outline: readonly Point[]): number {
  const doubled = outline.reduce((sum, { x, y }, index) => {
    const before = outline.at(index - 1) ?? { x, y };
    return sum + before.x * y - x * before.y;
  }, 0);
  return Math.abs(doubled) / 2;
}
