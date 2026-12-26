import type { PreviewItem } from '../api';
import { buildDisplayList, type DisplayItem } from '../engine/displayList';
import type { CanvasElement, ElementId, Rect, SceneData } from '../model/types';
import { IDLE } from '../state/viewStore';

const COVERED_OPACITY = 0.25;

export function snapshotItems(
  scene: SceneData,
  preview: readonly PreviewItem[],
  region: Rect,
): DisplayItem[] {
  const covered = new Set<ElementId>(
    preview.filter(isHandwritten).flatMap(({ replacesIds }) => replacesIds),
  );
  const items = buildDisplayList(
    { scene, selection: [], preview: [...preview] },
    { camera: { x: region.x, y: region.y, zoom: 1 }, viewport: region, interaction: IDLE },
  );

  const latest = new Map(items.map((item) => [item.element.id, item]));
  return [...latest.values()].map((item) => {
    const isCovered = item.element.type === 'stroke' && covered.has(item.element.id);
    return { ...item, opacity: isCovered ? COVERED_OPACITY : 1 };
  });
}

function isHandwritten({ elements }: { elements: CanvasElement[] }): boolean {
  return elements.some(({ type }) => type === 'stroke');
}
