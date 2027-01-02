import {
  clusterStrokes,
  groupIntoRows,
  inReadingOrder,
  rectBottom,
  rectUnion,
  type Author,
  type CanvasElement,
  type ElementId,
  type Rect,
  type StrokeElement,
} from '@/features/canvas';
import { truncate } from '@/shared/lib/truncate';
import { LIMITS, type ContextRegionKind } from '../protocol';
import { describeElement } from './describeElement';
import { detectGrid, detectGridDetails, gridSpanOfRect, type DetectedGrid } from './detectGrid';

export interface CanvasRegion {
  id: string;
  kind: ContextRegionKind;
  elementIds: ElementId[];
  bounds: Rect;
  selected: boolean;

  content?: string;

  colors?: string[];

  author?: Author;

  grid?: DetectedGrid;

  proposalId?: string;

  replacesElementIds?: ElementId[];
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
  firstAiNumber = 1,
): CanvasRegion[] {
  const selectedIds = new Set(selection);
  const isSelected = (element: CanvasElement) => selectedIds.has(element.id);

  const strokes = elements.filter((element) => element.type === 'stroke');
  const writing = [
    strokes.filter(isSelected),
    strokes.filter((stroke) => !isSelected(stroke)),
  ].flatMap((group) => findWriting(group, maxHeight));
  const strokeById = new Map(strokes.map((stroke) => [stroke.id, stroke]));
  let userIndex = 0;
  let aiIndex = 0;
  const inkRegions = writing.map(({ elementIds, bounds, author }): CanvasRegion => {
    const members = elementIds.flatMap((id) => strokeById.get(id) ?? []);
    const colors = inkColorsOf(members);
    const isAi = author === 'ai';
    const id = isAi ? `ai-${firstAiNumber + aiIndex++}` : `ink-${firstNumber + userIndex++}`;
    const rawSource = isAi ? members.find((stroke) => stroke.sourceText)?.sourceText : undefined;
    const content = rawSource ? truncate(rawSource, LIMITS.regionText) : undefined;
    const grid = detectGrid(members, bounds);
    return {
      id,
      kind: isAi ? 'ai' : 'ink',
      elementIds,
      bounds,
      selected: elementIds.some((elementId) => selectedIds.has(elementId)),
      author,
      ...(content ? { content } : {}),
      ...(colors ? { colors } : {}),
      ...(grid ? { grid } : {}),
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
        author: element.author,
        content: describeElement(element),
      },
    ];
  });

  return [...inkRegions, ...otherRegions];
}

type Writing = Pick<CanvasRegion, 'elementIds' | 'bounds'> & { author: Author };

function findWriting(strokes: StrokeElement[], maxHeight: number): Writing[] {
  const byId = new Map(strokes.map((stroke) => [stroke.id, stroke]));
  const grouped = new Map<string, StrokeElement[]>();
  const ungroupedUser: StrokeElement[] = [];
  const ungroupedAi: StrokeElement[] = [];
  for (const stroke of strokes) {
    if (stroke.groupId === undefined) {
      if (stroke.author === 'ai') ungroupedAi.push(stroke);
      else ungroupedUser.push(stroke);
      continue;
    }
    const members = grouped.get(stroke.groupId);
    if (members) members.push(stroke);
    else grouped.set(stroke.groupId, [stroke]);
  }

  const detectedGrids: DetectedGrid[] = [];
  const groupWritings = [...grouped.values()].flatMap((members): Writing[] => {
    const bounds = rectUnion(members);
    if (!bounds) return [];
    const author: Author = members.every((stroke) => stroke.author === 'ai') ? 'ai' : 'user';
    const pieces =
      bounds.height <= maxHeight
        ? [{ elementIds: members.map(({ id }) => id), bounds }]
        : splitBetweenLines(members, maxHeight);
    if (pieces.length === 1) {
      const match = detectGridDetails(members, bounds);
      if (match) {
        const bars = members.filter((stroke) => match.barStrokeIds.has(stroke.id));
        const nonBars = members.filter((stroke) => !match.barStrokeIds.has(stroke.id));
        if (bars.length >= 2 && nonBars.length > 0) {
          const barBounds = rectUnion(bars);
          const barMatch = barBounds ? detectGridDetails(bars, barBounds) : undefined;
          if (barBounds && barMatch) {
            if (barMatch.grid.rows <= 5 && barMatch.grid.cols <= 5) {
              detectedGrids.push(barMatch.grid);
            }
            return [
              { elementIds: bars.map(({ id }) => id), bounds: barBounds, author },
              ...partitionStrokesByGrid(nonBars, barMatch.grid, author, clusterFor),
            ];
          }
        }
        if (match.grid.rows <= 5 && match.grid.cols <= 5) detectedGrids.push(match.grid);
      }
    }
    return pieces.map((piece) => ({ ...piece, author }));
  });

  function clusterFor(group: StrokeElement[], author: Author): Writing[] {
    return clusterStrokes(group).flatMap((cluster) => {
      const pieces =
        cluster.bounds.height <= maxHeight
          ? [cluster]
          : splitBetweenLines(
              cluster.elementIds.flatMap((id) => byId.get(id) ?? []),
              maxHeight,
            );
      return pieces.map((piece) => ({ ...piece, author }));
    });
  }

  return inReadingOrder([
    ...groupWritings,
    ...splitUserByGrids(ungroupedUser, detectedGrids, clusterFor),
    ...clusterFor(ungroupedAi, 'ai'),
  ]);
}

function partitionStrokesByGrid(
  strokes: StrokeElement[],
  grid: DetectedGrid,
  author: Author,
  clusterFor: (group: StrokeElement[], author: Author) => Writing[],
): Writing[] {
  const outside: StrokeElement[] = [];
  const cellBuckets = new Map<string, StrokeElement[]>();
  const spanning: StrokeElement[] = [];

  for (const stroke of strokes) {
    const span = gridSpanOfRect(stroke, grid);
    if (!span) {
      outside.push(stroke);
      continue;
    }
    if (span.rows.length === 1 && span.cols.length === 1) {
      const key = `${span.rows[0]}:${span.cols[0]}`;
      const bucket = cellBuckets.get(key);
      if (bucket) bucket.push(stroke);
      else cellBuckets.set(key, [stroke]);
    } else {
      spanning.push(stroke);
    }
  }

  return [
    ...clusterFor(outside, author),
    ...[...cellBuckets.values()].flatMap((group) => clusterFor(group, author)),
    ...clusterFor(spanning, author),
  ];
}

function splitUserByGrids(
  strokes: StrokeElement[],
  grids: readonly DetectedGrid[],
  clusterFor: (group: StrokeElement[], author: Author) => Writing[],
): Writing[] {
  const outside: StrokeElement[] = [];
  const cellBuckets = new Map<string, StrokeElement[]>();
  const spanning = new Map<number, StrokeElement[]>();

  for (const stroke of strokes) {
    const matchIndex = grids.findIndex((grid) => gridSpanOfRect(stroke, grid) !== null);
    if (matchIndex === -1) {
      outside.push(stroke);
      continue;
    }
    const span = gridSpanOfRect(stroke, grids[matchIndex]!)!;
    if (span.rows.length === 1 && span.cols.length === 1) {
      const key = `${matchIndex}:${span.rows[0]}:${span.cols[0]}`;
      const bucket = cellBuckets.get(key);
      if (bucket) bucket.push(stroke);
      else cellBuckets.set(key, [stroke]);
    } else {
      const list = spanning.get(matchIndex);
      if (list) list.push(stroke);
      else spanning.set(matchIndex, [stroke]);
    }
  }

  const byId = new Map(outside.map((stroke) => [stroke.id, stroke]));
  const outsideWritings = clusterFor(outside, 'user').flatMap((cluster): Writing[] => {
    const members = cluster.elementIds.flatMap((id) => byId.get(id) ?? []);
    const match = detectGridDetails(members, cluster.bounds);
    if (!match) return [cluster];
    const bars = members.filter((stroke) => match.barStrokeIds.has(stroke.id));
    const nonBars = members.filter((stroke) => !match.barStrokeIds.has(stroke.id));
    if (bars.length < 2 || nonBars.length === 0) return [cluster];
    const barBounds = rectUnion(bars);
    const barMatch = barBounds ? detectGridDetails(bars, barBounds) : undefined;
    if (!barBounds || !barMatch) return [cluster];
    return [
      { elementIds: bars.map(({ id }) => id), bounds: barBounds, author: 'user' },
      ...partitionStrokesByGrid(nonBars, barMatch.grid, 'user', clusterFor),
    ];
  });

  const bucketWritings = [...cellBuckets.values()].flatMap((group) => clusterFor(group, 'user'));
  const spanningWritings = [...spanning.values()].flatMap((group) => clusterFor(group, 'user'));
  return [...outsideWritings, ...bucketWritings, ...spanningWritings];
}

function splitBetweenLines(
  strokes: StrokeElement[],
  maxHeight: number,
): Array<Pick<CanvasRegion, 'elementIds' | 'bounds'>> {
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
