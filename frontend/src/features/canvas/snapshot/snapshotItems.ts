/**
 * What a snapshot shows: the content, and the results that wait for the user's decision as if they
 * were already accepted, because the user sees them, too. Pure.
 */
import type { PreviewItem } from '../api';
import { buildDisplayList, type DisplayItem } from '../engine/displayList';
import type { CanvasElement, ElementId, Rect, SceneData } from '../model/types';
import { IDLE } from '../state/viewStore';

/** For handwriting under its clean version, when that is handwritten, too. */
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
  // Both versions of an edited block have the same id. The new one comes last and wins.
  const latest = new Map(items.map((item) => [item.element.id, item]));
  return [...latest.values()].map((item) => {
    const isCovered = item.element.type === 'stroke' && covered.has(item.element.id);
    return { ...item, opacity: isCovered ? COVERED_OPACITY : 1 };
  });
}

/** A typed version is only an outline in a snapshot, so what it replaces stays readable. */
function isHandwritten({ elements }: { elements: CanvasElement[] }): boolean {
  return elements.some(({ type }) => type === 'stroke');
}
