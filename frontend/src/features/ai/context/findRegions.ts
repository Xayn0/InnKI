/** Lists what the AI can refer to: clusters of handwriting, blocks, text, marks, pages, images. */
import {
  clusterStrokes,
  rectsIntersect,
  type CanvasElement,
  type ElementId,
  type Rect,
  type SceneData,
  type StrokeElement,
} from '@/features/canvas';
import type { ContextRegionKind } from '../protocol';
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

/** The backend accepts at most 500 regions. */
const MAX_REGIONS = 400;

/** All regions that overlap `area`, selected ones first. */
export function findRegions(
  scene: SceneData,
  selection: readonly ElementId[],
  area: Rect,
): CanvasRegion[] {
  const selectedIds = new Set(selection);
  const isSelected = (element: CanvasElement) => selectedIds.has(element.id);
  const visible = scene.order
    .flatMap((id) => scene.elements[id] ?? [])
    .filter((element) => rectsIntersect(element, area));

  // Selected strokes are clustered on their own: "this" is exactly what the user lassoed, even
  // when it is one line out of a dense paragraph.
  const strokes = visible.filter((element) => element.type === 'stroke');
  const inkRegions = [
    ...toInkRegions(strokes.filter(isSelected), true),
    ...toInkRegions(
      strokes.filter((stroke) => !isSelected(stroke)),
      false,
    ),
  ].map((region, index) => ({ ...region, id: `ink-${index + 1}` }));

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
    .slice(0, MAX_REGIONS);
}

function toInkRegions(strokes: StrokeElement[], selected: boolean): CanvasRegion[] {
  return clusterStrokes(strokes).map(({ id, elementIds, bounds }) => ({
    id,
    kind: 'ink',
    elementIds,
    bounds,
    selected,
  }));
}

function boundsOf({ x, y, width, height }: Rect): Rect {
  return { x, y, width, height };
}
