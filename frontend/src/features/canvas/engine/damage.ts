import { rectsIntersect, rectUnion } from '../model/geometry';
import type { Point, Rect, Size } from '../model/types';
import type { DisplayItem } from './displayList';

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

  for (const old of before.values()) changed.push(old.bounds);
  return rectUnion(changed);
}

export function strokesOnTop<T extends DisplayItem>(
  previous: readonly T[],
  next: readonly T[],
): T[] | null {
  const added = new Set<T>();
  let matched = 0;
  for (const item of next) {
    const old = previous[matched];
    if (old && looksTheSame(old, item)) matched += 1;
    else added.add(item);
  }
  const [first] = added;
  if (!first || matched < previous.length) return null;

  const above = next
    .slice(next.indexOf(first))
    .concat(next.filter(({ element }) => element.type === 'annotation'))
    .filter((item) => !added.has(item));
  const isFree = ({ element, opacity, selected, bounds }: DisplayItem) =>
    element.type === 'stroke' &&
    element.tool === 'pen' &&
    opacity === 1 &&
    !selected &&
    !above.some((item) => rectsIntersect(item.bounds, bounds));
  return [...added].every(isFree) ? [...added] : null;
}

function looksTheSame(a: DisplayItem, b: DisplayItem): boolean {
  return (
    a.element === b.element &&
    a.opacity === b.opacity &&
    a.selected === b.selected &&
    a.onPage === b.onPage &&
    a.at.x === b.at.x &&
    a.at.y === b.at.y &&
    (a.scale ?? 1) === (b.scale ?? 1)
  );
}
