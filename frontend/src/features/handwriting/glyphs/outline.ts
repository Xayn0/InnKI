import type { PenLine } from '../pen/line';

const BAND = 0.12;

const MAX_OVERLAP = 0.14;

export interface Outline {
  left: number;
  right: number;

  top: number;
  bottom: number;

  bands: ReadonlyMap<number, { left: number; right: number }>;
}

export function outlineOf(lines: readonly PenLine[], letterHeight: number): Outline {
  const bandHeight = BAND * letterHeight;
  const bands = new Map<number, { left: number; right: number }>();
  const outline = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity, bands };
  const add = (x: number, y: number) => {
    outline.left = Math.min(outline.left, x);
    outline.right = Math.max(outline.right, x);
    outline.top = Math.min(outline.top, y);
    outline.bottom = Math.max(outline.bottom, y);
    const key = Math.floor(y / bandHeight);
    const band = bands.get(key);
    bands.set(key, {
      left: Math.min(band?.left ?? x, x),
      right: Math.max(band?.right ?? x, x),
    });
  };
  for (const { points } of lines) {
    points.forEach((point, index) => {
      const from = points[index - 1] ?? point;
      const steps = Math.ceil((2 * Math.abs(point.y - from.y)) / bandHeight) || 1;
      for (let step = 1; step <= steps; step += 1) {
        const t = step / steps;
        add(from.x + (point.x - from.x) * t, from.y + (point.y - from.y) * t);
      }
    });
  }
  return outline;
}

export function advance(
  first: Outline,
  second: Outline,
  gap: number,
  letterHeight: number,
  maxOverlap = MAX_OVERLAP,
): number {
  let distance = first.right - second.left - maxOverlap * letterHeight;
  for (const [key, band] of first.bands) {
    for (const neighbor of [key - 1, key, key + 1]) {
      const other = second.bands.get(neighbor);
      if (other) distance = Math.max(distance, band.right - other.left);
    }
  }
  return distance + gap;
}
