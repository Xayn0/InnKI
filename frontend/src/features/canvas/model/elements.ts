/** Small pure helpers for reading elements from a scene and for moving or copying them. */
import { nanoid } from 'nanoid';
import { markBounds, noteBounds } from './annotation';
import type { CanvasElement, ElementId, Point, Rect, SceneData } from './types';

/** All elements in paint order, back to front. */
export function sceneElements(scene: SceneData): CanvasElement[] {
  return pickElements(scene, scene.order);
}

/** The elements with the given ids, skipping ids that no longer exist. */
export function pickElements(scene: SceneData, ids: readonly ElementId[]): CanvasElement[] {
  return ids.flatMap((id) => scene.elements[id] ?? []);
}

/** The paper an element takes up: its box, and for an AI mark what is drawn, and its note. */
export function occupiedAreas(element: CanvasElement): Rect[] {
  if (element.type !== 'annotation') return [element];
  const note = noteBounds(element);
  return note ? [markBounds(element), note] : [markBounds(element)];
}

export function moveElement<T extends CanvasElement>(element: T, offset: Point): T {
  return { ...element, x: element.x + offset.x, y: element.y + offset.y };
}

/** Independent copies with new ids, shifted by `offset`. */
export function copyElements(elements: readonly CanvasElement[], offset: Point): CanvasElement[] {
  const createdAt = Date.now();
  return elements.map((element) => ({ ...moveElement(element, offset), id: nanoid(), createdAt }));
}
