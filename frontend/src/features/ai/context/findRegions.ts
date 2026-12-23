/** Lists what the AI can refer to: clusters of handwriting, blocks, text, marks, pages, images. */
import {
  clusterStrokes,
  rectsIntersect,
  sceneElements,
  type CanvasElement,
  type ElementId,
  type Rect,
  type SceneData,
} from '@/features/canvas';
import { LIMITS, type ContextRegionKind } from '../protocol';
import { describeElement } from './describeElement';

/** A region in world coordinates, with the elements it consists of. */
export interface CanvasRegion {
  id: string;
  kind: ContextRegionKind;
  elementIds: ElementId[];
  bounds: Rect;
  selected: boolean;
  /** Source text. Absent for handwriting and images, which the AI reads from the snapshot. */
  content?: string;
}

/** All regions that overlap `area`, selected ones first. */
export function findRegions(
  scene: SceneData,
  selection: readonly ElementId[],
  area: Rect,
): CanvasRegion[] {
  const selectedIds = new Set(selection);
  const isSelected = (element: CanvasElement) => selectedIds.has(element.id);
  const visible = sceneElements(scene).filter((element) => rectsIntersect(element, area));

  // Selected strokes are clustered on their own: "this" is exactly what the user lassoed, even
  // when it is one line out of a dense paragraph.
  const strokes = visible.filter((element) => element.type === 'stroke');
  const clusters = [
    ...clusterStrokes(strokes.filter(isSelected)),
    ...clusterStrokes(strokes.filter((stroke) => !isSelected(stroke))),
  ];
  const inkRegions = clusters.map(({ elementIds, bounds }, index): CanvasRegion => ({
    id: `ink-${index + 1}`,
    kind: 'ink',
    elementIds,
    bounds,
    selected: elementIds.some((id) => selectedIds.has(id)),
  }));

  const otherRegions = visible.flatMap((element): CanvasRegion[] => {
    if (element.type === 'stroke') return [];
    return [
      {
        id: element.id,
        kind: element.type,
        elementIds: [element.id],
        bounds: boundsOf(element),
        selected: isSelected(element),
        content: describeElement(element),
      },
    ];
  });

  return [...inkRegions, ...otherRegions]
    .toSorted((a, b) => Number(b.selected) - Number(a.selected))
    .slice(0, LIMITS.regions);
}

function boundsOf({ x, y, width, height }: Rect): Rect {
  return { x, y, width, height };
}
