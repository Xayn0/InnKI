import { rectUnion } from '@/features/canvas/model/geometry';
import type { CanvasElement } from '@/features/canvas/model/types';
import { fingerprint } from './fingerprint';

const COPY_GAP = 24;

export function isSameButMoved(a: CanvasElement, b: CanvasElement): boolean {
  return fingerprint({ ...a, x: 0, y: 0 }) === fingerprint({ ...b, x: 0, y: 0 });
}

export function placeBelow(elements: CanvasElement[]): CanvasElement[] {
  const bounds = rectUnion(elements);
  if (!bounds) return [];
  return elements.map((element) => ({
    ...element,
    y: element.y + bounds.height + COPY_GAP,
    id: `${element.id}~${fingerprint(element)}`,
    groupId: element.groupId && `${element.groupId}~copy`,
  }));
}
