import { nanoid } from 'nanoid';
import { markBounds, noteBounds } from './annotation';
import { rectsIntersect } from './geometry';
import type { CanvasElement, ElementId, Point, Rect, SceneData } from './types';

export function sceneElements(scene: SceneData): CanvasElement[] {
  return pickElements(scene, scene.order);
}

export function pickElements(scene: SceneData, ids: readonly ElementId[]): CanvasElement[] {
  return ids.flatMap((id) => scene.elements[id] ?? []);
}

export function occupiedAreas(element: CanvasElement): Rect[] {
  if (element.type !== 'annotation') return [element];
  const note = noteBounds(element);
  return note ? [markBounds(element), note] : [markBounds(element)];
}

export function hasContentIn(scene: SceneData, area: Rect): boolean {
  const found = scene.order.findLast((id) => {
    const element = scene.elements[id];
    return element && occupiedAreas(element).some((rect) => rectsIntersect(rect, area));
  });
  return found !== undefined;
}

export function moveElement<T extends CanvasElement>(element: T, offset: Point): T {
  return { ...element, x: element.x + offset.x, y: element.y + offset.y };
}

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

export function wholeGroup(scene: SceneData, { id, groupId }: CanvasElement): ElementId[] {
  if (groupId === undefined) return [id];
  return scene.order.filter((other) => scene.elements[other]?.groupId === groupId);
}
