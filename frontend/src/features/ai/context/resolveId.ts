import type { CanvasElement, ElementId, SceneData } from '@/features/canvas';
import type { RunContext, ShownRegion, ShownSection } from './buildRunContext';

export function resolveRegion(
  id: string | undefined,
  context: Pick<RunContext, 'regions'>,
): ShownRegion | undefined {
  if (!id) return undefined;
  const direct = context.regions.get(id);
  if (direct) return direct;
  for (const region of context.regions.values()) {
    if (region.elementIds.includes(id)) return region;
  }
  return undefined;
}

export function resolveRegionOrSection(
  id: string | undefined,
  context: Pick<RunContext, 'regions' | 'sections'>,
): ShownRegion | ShownSection | undefined {
  if (!id) return undefined;
  return resolveRegion(id, context) ?? context.sections.get(id);
}

export function resolveElementIds(
  id: string | undefined,
  context: Pick<RunContext, 'regions' | 'sections'>,
  scene: SceneData,
): ElementId[] {
  if (!id) return [];
  const found = resolveRegionOrSection(id, context);
  if (found) return found.elementIds;
  return id in scene.elements ? [id] : [];
}

export function resolveElement(
  id: string | undefined,
  context: Pick<RunContext, 'regions'>,
  scene: SceneData,
): CanvasElement | undefined {
  if (!id) return undefined;
  const region = resolveRegion(id, context);
  if (region) {
    for (const elementId of region.elementIds) {
      const element = scene.elements[elementId];
      if (element) return element;
    }
  }
  return scene.elements[id];
}
