/**
 * Reads how the user has organised a page: what is on it, the frames to put something in, and the
 * sections it is divided into, by lines or by wide gaps. The AI gets to know them, and results stay in
 * the section they belong to. Pure.
 */
import {
  polygonContainsPoint,
  rectCenter,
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
import { findRegions, type CanvasRegion } from '../context/findRegions';
import { divideByGaps, divideByLines, type Part } from './divide';
import { findDividers, type Divider } from './dividers';
import { findFrames, type Frame } from './frames';
import { readLines } from './textLines';

export interface PageSection {
  id: string;
  regions: CanvasRegion[];
  /** The content, without the free paper around it. */
  bounds: Rect;
  /** Up to the next section. */
  area: Limits;
  /** Up to the lines that the user has drawn. */
  enclosure: Limits;
}

export interface Page {
  /** Selected ones first, then frames, then the others in reading order. */
  regions: CanvasRegion[];
  /** In reading order. */
  sections: PageSection[];
}

export const EVERYWHERE: Limits = {
  left: -Infinity,
  top: -Infinity,
  right: Infinity,
  bottom: Infinity,
};
/** On a page without handwriting. */
const USUAL_LETTER = 22;
/**
 * A frame up to this size, in letters, is a part of the writing in it, like the boxes of a flow chart
 * or the one around a result.
 */
const LABEL_SIZE = { width: 12, height: 6 };
/** Dots that the pen leaves by accident are not taken for content, up to this share of a letter. */
const SPECK = 0.3;

/**
 * Handwriting that is taller than `maxHeight` becomes several regions. `waiting` is where results are
 * that the user has not accepted yet, and that are not in the scene for this reason.
 */
export function readPage(
  scene: SceneData,
  selection: readonly ElementId[] = [],
  maxHeight = Infinity,
  waiting: readonly Rect[] = [],
): Page {
  const elements = sceneElements(scene);
  const strokes = strokesAmong(elements);
  const letter = capitalHeight(strokes.filter(({ author }) => author === 'user')) ?? USUAL_LETTER;
  // The pages of a PDF have their own order. What is written on them does not divide them.
  const isPdf = elements.some(({ type }) => type === 'pdf-page');
  const frames = isPdf ? [] : framesOn(elements, letter, waiting);
  const frameIds = new Set(frames.flatMap(({ elementIds }) => elementIds));
  const unframed = strokes.filter(({ id }) => !frameIds.has(id));
  const dividers = isPdf ? [] : findDividers(unframed, letter);
  const dividerIds = new Set(dividers.flatMap(({ elementIds }) => elementIds));
  const content = elements.filter(({ id }) => !dividerIds.has(id) && !frameIds.has(id));

  const regions: CanvasRegion[] = [];
  const sections: PageSection[] = [];
  let inkCount = 0;
  let frameCount = 0;
  for (const { items, area: enclosure } of divideByLines<CanvasElement | PageFrame>(
    { items: [...frames, ...content], area: EVERYWHERE },
    dividers,
  )) {
    const written = items.filter((item): item is CanvasElement => !isFrame(item));
    const writing = findRegions(written, selection, maxHeight, inkCount + 1);
    inkCount += writing.filter(({ kind }) => kind === 'ink').length;
    const framesHere = items
      .filter(isFrame)
      .map((frame, index) => describeFrame(frame, frameCount + 1 + index, selection));
    frameCount += framesHere.length;
    const found = [...framesHere, ...writing];
    regions.push(...found);
    const lineGap = readLines(strokesAmong(written))?.gap ?? 0;
    const whole: Part<CanvasRegion> = { items: found, area: enclosure };
    for (const part of isPdf ? [whole] : divideByGaps(whole, letter, lineGap)) {
      const bounds = rectUnion(part.items.map((region) => region.bounds));
      if (!bounds) continue;
      const id = `section-${sections.length + 1}`;
      sections.push({ id, regions: part.items, bounds, area: part.area, enclosure });
    }
  }
  regions.push(
    ...dividers.map((divider, index) => describeDivider(divider, inkCount + 1 + index, selection)),
  );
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

/** The frames that something is in or can be put into, apart from those that belong to a label. */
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

export function isFrameRegion({ id }: Pick<CanvasRegion, 'id'>): boolean {
  return id.startsWith(FRAME_ID);
}

function describeFrame(
  { x, y, width, height, elementIds, isEmpty }: PageFrame,
  number: number,
  selection: readonly ElementId[],
): CanvasRegion {
  return {
    id: `${FRAME_ID}${number}`,
    kind: 'ink',
    elementIds,
    bounds: { x, y, width, height },
    selected: elementIds.some((id) => selection.includes(id)),
    content: isEmpty
      ? 'A frame that the user has drawn. It is still empty.'
      : 'A frame that the user has drawn around what is in it.',
  };
}

/** A region as well, because the user may want to get rid of it. */
function describeDivider(
  { bounds, elementIds }: Divider,
  number: number,
  selection: readonly ElementId[],
): CanvasRegion {
  return {
    id: `ink-${number}`,
    kind: 'ink',
    elementIds,
    bounds,
    selected: elementIds.some((id) => selection.includes(id)),
    content: 'A line that divides the page',
  };
}

function strokesAmong(elements: readonly CanvasElement[]): StrokeElement[] {
  return elements.filter((element) => element.type === 'stroke');
}
