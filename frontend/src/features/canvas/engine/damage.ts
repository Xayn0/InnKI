/** Works out which parts of the ink canvas need repainting. Pure; InkLayer.ts does the painting. */
import { rectUnion } from '../model/geometry';
import type { Point, Rect, Size } from '../model/types';
import type { DisplayItem } from './displayList';

/** The strips of a bitmap of `size` that become empty when its content is shifted by `shift`. */
export function exposedStrips(shift: Point, size: Size): Rect[] {
  const { width, height } = size;
  if (Math.abs(shift.x) >= width || Math.abs(shift.y) >= height) {
    return [{ x: 0, y: 0, width, height }];
  }
  const strips: Rect[] = [];
  if (shift.x !== 0) {
    const x = shift.x > 0 ? 0 : width + shift.x;
    strips.push({ x, y: 0, width: Math.abs(shift.x), height });
  }
  if (shift.y !== 0) {
    const y = shift.y > 0 ? 0 : height + shift.y;
    strips.push({ x: 0, y, width, height: Math.abs(shift.y) });
  }
  return strips;
}

/** The world area covering everything that looks different in `next`, or null if nothing does. */
export function changedArea(
  previous: readonly DisplayItem[],
  next: readonly DisplayItem[],
): Rect | null {
  const before = new Map(previous.map((item) => [item.element.id, item]));
  const changed: Rect[] = [];
  for (const item of next) {
    const old = before.get(item.element.id);
    before.delete(item.element.id);
    if (!old) changed.push(item.bounds);
    else if (!looksTheSame(old, item)) changed.push(old.bounds, item.bounds);
  }
  // Whatever is left over is no longer shown.
  for (const old of before.values()) changed.push(old.bounds);
  return rectUnion(changed);
}

function looksTheSame(a: DisplayItem, b: DisplayItem): boolean {
  return (
    a.element === b.element &&
    a.opacity === b.opacity &&
    a.selected === b.selected &&
    a.onPage === b.onPage &&
    a.at.x === b.at.x &&
    a.at.y === b.at.y
  );
}
