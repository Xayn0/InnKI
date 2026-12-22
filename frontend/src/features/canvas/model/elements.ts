/** Small pure helpers for reading elements from a scene and for moving or copying them. */
import { nanoid } from 'nanoid';
import type { CanvasElement, ElementId, Point, SceneData } from './types';

/** All elements in paint order, back to front. */
export function sceneElements(scene: SceneData): CanvasElement[] {
  return pickElements(scene, scene.order);
}

/** The elements with the given ids, skipping ids that no longer exist. */
export function pickElements(scene: SceneData, ids: readonly ElementId[]): CanvasElement[] {
  return ids.flatMap((id) => scene.elements[id] ?? []);
}

export function moveElement<T extends CanvasElement>(element: T, offset: Point): T {
  return { ...element, x: element.x + offset.x, y: element.y + offset.y };
}

/** Independent copies with new ids, shifted by `offset`. */
export function copyElements(elements: readonly CanvasElement[], offset: Point): CanvasElement[] {
  const createdAt = Date.now();
  return elements.map((element) => ({ ...moveElement(element, offset), id: nanoid(), createdAt }));
}
