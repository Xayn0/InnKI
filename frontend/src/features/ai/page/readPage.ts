import {
  polygonContainsPoint,
  rectCenter,
  rectContainsPoint,
  rectsIntersect,
  rectUnion,
  sceneElements,
  type CanvasElement,
  type ElementId,
  type Limits,
  type Rect,
  type SceneData,
  type StrokeElement,
  capitalHeight,
} from '@/features/canvas';
import { detectGrid } from '../context/detectGrid';
import { findRegions, type CanvasRegion } from '../context/findRegions';
import { divideByGaps, divideByLines, type Part } from './divide';
import { findDividers, type Divider } from './dividers';
import { findFrames, type Frame } from './frames';
import { readLines } from './textLines';

export interface PageSection {
  id: string;
  regions: CanvasRegion[];

  bounds: Rect;

  area: Limits;

  enclosure: Limits;
}

export interface Page {
  regions: CanvasRegion[];

  sections: PageSection[];
}

export const EVERYWHERE: Limits = {
  left: -Infinity,
  top: -Infinity,
  right: Infinity,
  bottom: Infinity,
};

const USUAL_LETTER = 22;

const LABEL_SIZE = { width: 7, height: 3.3 };

const SPECK = 0.3;

export function readPage(
  scene: SceneData,
  selection: readonly ElementId[] = [],
  maxHeight = Infinity,
  waiting: readonly Rect[] = [],
): Page {
  const elements = sceneElements(scene);
  const strokes = strokesAmong(elements);
  const letter = capitalHeight(strokes.filter(({ author }) => author === 'user')) ?? USUAL_LETTER;

  const isPdf = elements.some(({ type }) => type === 'pdf-page');
  const frames = framesOn(elements, letter, waiting);
  const frameIds = new Set(frames.flatMap(({ elementIds }) => elementIds));
  const unframed = strokes.filter(({ id }) => !frameIds.has(id));
  const gridBounds = groupedGridBounds(unframed);
  const dividers = isPdf
    ? []
    : findDividers(unframed, letter).filter((divider) => !insideGrid(divider, gridBounds));
  const dividerIds = new Set(dividers.flatMap(({ elementIds }) => elementIds));
  const content = elements.filter(({ id }) => !dividerIds.has(id) && !frameIds.has(id));

  const regions: CanvasRegion[] = [];
  const sections: PageSection[] = [];
  let inkCount = 0;
  let aiCount = 0;
  let frameCount = 0;
  for (const { items, area: enclosure } of divideByLines<CanvasElement | PageFrame>(
    { items: [...frames, ...content], area: EVERYWHERE },
    dividers,
  )) {
    const written = items.filter((item): item is CanvasElement => !isFrame(item));
    const writing = findRegions(written, selection, maxHeight, inkCount + 1, aiCount + 1);
    inkCount += writing.filter(({ id }) => id.startsWith('ink-')).length;
    aiCount += writing.filter(({ id }) => id.startsWith('ai-')).length;
    const framesHere = items
      .filter(isFrame)
      .map((frame, index) => describeFrame(frame, frameCount + 1 + index, selection));
    frameCount += framesHere.length;
    const found = [...framesHere, ...writing];
    regions.push(...found);
    const lineGap = readLines(strokesAmong(written))?.gap ?? 0;
    const whole: Part<CanvasRegion> = { items: found, area: enclosure };
    const partHasPdf = found.some(({ kind }) => kind === 'pdf-page');
    for (const part of partHasPdf ? [whole] : divideByGaps(whole, letter, lineGap)) {
      const bounds = rectUnion(part.items.map((region) => region.bounds));
      if (!bounds) continue;
      const id = `section-${sections.length + 1}`;
      sections.push({ id, regions: part.items, bounds, area: part.area, enclosure });
    }
  }
  regions.push(...dividers.map((divider, index) => describeDivider(divider, index + 1, selection)));
  return {
    regions: regions.toSorted(
      (a, b) =>
        Number(b.selected) - Number(a.selected) ||
        Number(isFrameRegion(b)) - Number(isFrameRegion(a)),
    ),
    sections,
  };
}

interface PageFrame extends Frame {
  isEmpty: boolean;
}

function framesOn(
  elements: readonly CanvasElement[],
  letter: number,
  waiting: readonly Rect[],
): PageFrame[] {
  return findFrames(strokesAmong(elements), letter).flatMap((frame) => {
    const inside = elements.filter(
      (element) =>
        !frame.elementIds.includes(element.id) &&
        Math.max(element.width, element.height) > SPECK * letter &&
        polygonContainsPoint(frame.outline, rectCenter(element)),
    );
    const isSmall =
      frame.width < LABEL_SIZE.width * letter && frame.height < LABEL_SIZE.height * letter;
    if (isSmall && strokesAmong(inside).some(({ author }) => author === 'user')) return [];
    const isTaken = waiting.some((rect) => polygonContainsPoint(frame.outline, rectCenter(rect)));
    return [{ ...frame, isEmpty: inside.length === 0 && !isTaken }];
  });
}

function isFrame(item: CanvasElement | PageFrame): item is PageFrame {
  return 'outline' in item;
}

const FRAME_ID = 'frame-';

export function isFrameRegion(
  region: Pick<CanvasRegion, 'id'> & Partial<Pick<CanvasRegion, 'kind'>>,
): boolean {
  return region.kind === 'frame' || region.id.startsWith(FRAME_ID);
}

function describeFrame(
  { x, y, width, height, elementIds, isEmpty }: PageFrame,
  number: number,
  selection: readonly ElementId[],
): CanvasRegion {
  return {
    id: `${FRAME_ID}${number}`,
    kind: 'frame',
    elementIds,
    bounds: { x, y, width, height },
    selected: elementIds.some((id) => selection.includes(id)),
    author: 'user',
    content: isEmpty
      ? 'A frame that the user has drawn. It is still empty.'
      : 'A frame that the user has drawn around what is in it.',
  };
}

function describeDivider(
  { bounds, elementIds }: Divider,
  number: number,
  selection: readonly ElementId[],
): CanvasRegion {
  return {
    id: `div-${number}`,
    kind: 'divider',
    elementIds,
    bounds,
    selected: elementIds.some((id) => selection.includes(id)),
    author: 'user',
    content: 'A line that divides the page',
  };
}

function strokesAmong(elements: readonly CanvasElement[]): StrokeElement[] {
  return elements.filter((element) => element.type === 'stroke');
}

function groupedGridBounds(strokes: readonly StrokeElement[]): Rect[] {
  const grouped = new Map<string, StrokeElement[]>();
  for (const stroke of strokes) {
    if (stroke.groupId === undefined) continue;
    const members = grouped.get(stroke.groupId);
    if (members) members.push(stroke);
    else grouped.set(stroke.groupId, [stroke]);
  }
  const rects: Rect[] = [];
  for (const members of grouped.values()) {
    const bounds = rectUnion(members);
    if (bounds && detectGrid(members, bounds)) rects.push(bounds);
  }
  return rects;
}

function insideGrid(divider: Divider, grids: readonly Rect[]): boolean {
  const center = rectCenter(divider.bounds);
  return grids.some(
    (grid) =>
      rectsIntersect(divider.bounds, grid) &&
      rectContainsPoint(grid, center) &&
      divider.bounds.width <= grid.width * 1.35 &&
      divider.bounds.height <= grid.height * 1.35,
  );
}
