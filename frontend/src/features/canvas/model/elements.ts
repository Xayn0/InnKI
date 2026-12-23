/** Small pure helpers for reading elements from a scene and for moving or copying them. */
import { nanoid } from 'nanoid';
import { markBounds, noteBounds } from './annotation';
import { rectsIntersect } from './geometry';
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

/** Whether any part of the content is in the area. */
export function hasContentIn(scene: SceneData, area: Rect): boolean {
  // From the back, because the latest element is the most likely to be on screen.
  const found = scene.order.findLast((id) => {
    const element = scene.elements[id];
    return element && occupiedAreas(element).some((rect) => rectsIntersect(rect, area));
  });
  return found !== undefined;
}

export function moveElement<T extends CanvasElement>(element: T, offset: Point): T {
  return { ...element, x: element.x + offset.x, y: element.y + offset.y };
}

/** Independent copies with new ids, shifted by `offset`. What belonged together still does. */
export function copyElements(elements: readonly CanvasElement[], offset: Point): CanvasElement[] {
  const createdAt = Date.now();
  const groupIds = new Map<string, string>();
  return elements.map((element) => {
    const copy = { ...moveElement(element, offset), id: nanoid(), createdAt };
    const { groupId } = element;
    if (groupId === undefined) return copy;
    if (!groupIds.has(groupId)) groupIds.set(groupId, nanoid());
    return { ...copy, groupId: groupIds.get(groupId) };
  });
}

/** An element together with everything that belongs to the same result. */
export function wholeGroup(scene: SceneData, { id, groupId }: CanvasElement): ElementId[] {
  if (groupId === undefined) return [id];
  return scene.order.filter((other) => scene.elements[other]?.groupId === groupId);
}
