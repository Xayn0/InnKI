import {
  clusterStrokes,
  groupIntoRows,
  inReadingOrder,
  rectBottom,
  rectUnion,
  type CanvasElement,
  type ElementId,
  type Rect,
  type StrokeElement,
} from '@/features/canvas';
import type { ContextRegionKind } from '../protocol';
import { describeElement } from './describeElement';

export interface CanvasRegion {
  id: string;
  kind: ContextRegionKind;
  elementIds: ElementId[];
  bounds: Rect;
  selected: boolean;

  content?: string;

  colors?: string[];

  proposalId?: string;
}

const COLOR_NAMES: Readonly<Record<string, string>> = {
  'ink.default': 'default',
  'ink.blue': 'blue',
  'ink.red': 'red',
  'ink.green': 'green',
  'ink.orange': 'orange',
  'ink.ai': 'ai',
};

export function inkColorsOf(strokes: readonly StrokeElement[]): string[] | undefined {
  const seen: string[] = [];
  for (const stroke of strokes) {
    if (stroke.tool !== 'pen') continue;
    const name = COLOR_NAMES[stroke.color] ?? stroke.color;
    if (!seen.includes(name)) seen.push(name);
  }
  if (seen.length === 0 || (seen.length === 1 && seen[0] === 'default')) return undefined;
  return seen;
}

export function findRegions(
  elements: readonly CanvasElement[],
  selection: readonly ElementId[],
  maxHeight: number,
  firstNumber = 1,
): CanvasRegion[] {
  const selectedIds = new Set(selection);
  const isSelected = (element: CanvasElement) => selectedIds.has(element.id);

  const strokes = elements.filter((element) => element.type === 'stroke');
  const writing = [
    strokes.filter(isSelected),
    strokes.filter((stroke) => !isSelected(stroke)),
  ].flatMap((group) => findWriting(group, maxHeight));
  const strokeById = new Map(strokes.map((stroke) => [stroke.id, stroke]));
  const inkRegions = writing.map(({ elementIds, bounds }, index): CanvasRegion => {
    const members = elementIds.flatMap((id) => strokeById.get(id) ?? []);
    const colors = inkColorsOf(members);
    return {
      id: `ink-${firstNumber + index}`,
      kind: 'ink',
      elementIds,
      bounds,
      selected: elementIds.some((id) => selectedIds.has(id)),
      ...(colors ? { colors } : {}),
    };
  });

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

  return [...inkRegions, ...otherRegions];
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
