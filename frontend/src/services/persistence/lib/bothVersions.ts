/**
 * What was edited on two sides is kept twice, one version below the other: nobody but the user can tell
 * which one is right.
 */
import { rectUnion } from '@/features/canvas/model/geometry';
import type { CanvasElement } from '@/features/canvas/model/types';
import { fingerprint } from './fingerprint';

/** Between an element and its other version below. */
const COPY_GAP = 24;

/** Where something is matters less than what it is: one place is taken, without a copy. */
export function isSameButMoved(a: CanvasElement, b: CanvasElement): boolean {
  return fingerprint({ ...a, x: 0, y: 0 }) === fingerprint({ ...b, x: 0, y: 0 });
}

/** Moves the elements as one, so that writing stays together. Applied twice, their ids are the same. */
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
