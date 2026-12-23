/** Lists what the AI can refer to: clusters of handwriting, blocks, text, marks, pages, images. */
import {
  clusterStrokes,
  groupIntoRows,
  inReadingOrder,
  rectBottom,
  rectUnion,
  sceneElements,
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
  /** Source text. Absent for handwriting and images, which the AI reads from the picture. */
  content?: string;
  /** The proposal that it belongs to, when the user has not decided about it yet. */
  proposalId?: string;
}

/**
 * All regions of a document, selected ones first, handwriting in reading order. Handwriting that is
 * taller than `maxHeight` becomes several regions, so that each of them fits into one picture.
 */
export function findRegions(
  scene: SceneData,
  selection: readonly ElementId[],
  maxHeight: number,
): CanvasRegion[] {
  const selectedIds = new Set(selection);
  const isSelected = (element: CanvasElement) => selectedIds.has(element.id);
  const elements = sceneElements(scene);

  // Selected strokes are clustered on their own: "this" is exactly what the user lassoed, even
  // when it is one line out of a dense paragraph.
  const strokes = elements.filter((element) => element.type === 'stroke');
  const writing = [
    strokes.filter(isSelected),
    strokes.filter((stroke) => !isSelected(stroke)),
  ].flatMap((group) => findWriting(group, maxHeight));
  const inkRegions = writing.map(({ elementIds, bounds }, index): CanvasRegion => ({
    id: `ink-${index + 1}`,
    kind: 'ink',
    elementIds,
    bounds,
    selected: elementIds.some((id) => selectedIds.has(id)),
  }));

  const otherRegions = elements.flatMap((element): CanvasRegion[] => {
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

  return [...inkRegions, ...otherRegions].toSorted(
    (a, b) => Number(b.selected) - Number(a.selected),
  );
}

type Writing = Pick<CanvasRegion, 'elementIds' | 'bounds'>;

function findWriting(strokes: StrokeElement[], maxHeight: number): Writing[] {
  const byId = new Map(strokes.map((stroke) => [stroke.id, stroke]));
  const grouped = new Map<string, StrokeElement[]>();
  const ungrouped: StrokeElement[] = [];
  for (const stroke of strokes) {
    if (stroke.groupId === undefined) {
      ungrouped.push(stroke);
      continue;
    }
    const members = grouped.get(stroke.groupId);
    if (members) members.push(stroke);
    else grouped.set(stroke.groupId, [stroke]);
  }

  const groupWritings = [...grouped.values()].flatMap((members) => {
    const bounds = rectUnion(members);
    if (!bounds) return [];
    return bounds.height <= maxHeight
      ? [{ elementIds: members.map(({ id }) => id), bounds }]
      : splitBetweenLines(members, maxHeight);
  });

  const clusteredWritings = clusterStrokes(ungrouped).flatMap((cluster) => {
    if (cluster.bounds.height <= maxHeight) return [cluster];
    const members = cluster.elementIds.flatMap((id) => byId.get(id) ?? []);
    return splitBetweenLines(members, maxHeight);
  });

  return inReadingOrder([...groupWritings, ...clusteredWritings]);
}

/** Divides a long text into pieces no taller than `maxHeight`, and never within a line. */
function splitBetweenLines(strokes: StrokeElement[], maxHeight: number): Writing[] {
  const pieces: StrokeElement[][] = [];
  let top = -Infinity;
  for (const line of groupIntoRows(strokes, (stroke) => stroke)) {
    const bounds = rectUnion(line);
    if (bounds && rectBottom(bounds) - top <= maxHeight) {
      pieces.at(-1)?.push(...line);
    } else {
      pieces.push(line);
      top = bounds?.y ?? top;
    }
  }
  return pieces.flatMap((piece) => {
    const bounds = rectUnion(piece);
    return bounds ? [{ elementIds: piece.map(({ id }) => id), bounds }] : [];
  });
}

function boundsOf({ x, y, width, height }: Rect): Rect {
  return { x, y, width, height };
}
