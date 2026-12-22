import type { ElementId, SceneData } from '../model/types';

/** A copy of the scene without the given elements. */
export function withoutElements(scene: SceneData, ids: ReadonlySet<ElementId>): SceneData {
  const elements = { ...scene.elements };
  for (const id of ids) delete elements[id];
  return { ...scene, elements, order: scene.order.filter((id) => !ids.has(id)) };
}
