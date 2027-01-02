import { nanoid } from 'nanoid';
import { BLOCK_WIDTHS, sizeBlock, sizeBlockAt } from '@/features/blocks';
import {
  useToolStore,
  type BlockData,
  type BlockElement,
  type Point,
  type Rect,
  type Size,
} from '@/features/canvas';
import { clamp } from '@/shared/lib/clamp';
import { measureByHand, writeByHand, type HandwritingStyle } from '@/features/handwriting';
import { describeBlock } from '../context/describeElement';
import type { AnswerStyle, SizeHint, WidthHint } from '../protocol';
import { letterAt, type Surroundings } from './blockPlacement';
import {
  BLOCK_CANDIDATE_WIDTHS,
  fitToBox,
  freeLetterHeight,
  HANDWRITING_LINE_EMS,
  insideLetterBounds,
  SIZE_STEP,
  type FitCandidate,
} from './fitResult';
import { handNear, readablePenSize, scaleFor, USUAL_LETTER } from './handwritingNear';
import type { PagePlace } from './pagePlace';
import type { Result } from './PendingProposal';
import { hasExplicitLines, keepVerseLines } from './verseLines';

export interface Writers {
  size: (data: BlockData, hint?: WidthHint) => Promise<Size>;
  sizeAt?: (data: BlockData, maxWidths: readonly number[]) => Promise<Size[]>;
  write: typeof writeByHand;
  measure?: typeof measureByHand;
}

export const WRITERS: Writers = {
  size: sizeBlock,
  sizeAt: sizeBlockAt,
  write: writeByHand,
  measure: measureByHand,
};

export interface Composed {
  size: Size;
  fitsInside?: boolean;
  placeAt: (position: Point) => Result;
}

export interface CompositionOptions {
  style: AnswerStyle;
  width?: WidthHint;

  size?: SizeHint;

  scaleFactor?: number;

  hasExplicitColors?: boolean;

  currentLetter?: number;

  originalWidth?: number;

  place: Pick<PagePlace, 'anchor' | 'strokes' | 'lines'> | null;

  maxWidth?: number;

  fitInside?: Rect;

  surroundingLetter?: number | null;
  surroundings: Surroundings;
}

const LINE_WIDTHS: Record<WidthHint, number> = { narrow: 16, medium: 26, wide: 40 };

const MAX_SHARE_OF_SCREEN = 0.85;

const SMALLEST_SCALE = 0.7;
const SMALLEST_TYPED_SCALE = 0.65;

const LINE_DISTANCES = { min: 1.6, max: 2.4 };
const TYPED_HINTS: readonly WidthHint[] = ['narrow', 'medium', 'wide'];

export async function composeResult(
  data: BlockData,
  options: CompositionOptions,
  writers: Writers,
): Promise<Composed> {
  const content = options.fitInside ? withOwnLines(data) : data;
  const byHand = options.style === 'handwriting' ? await write(content, options, writers) : null;
  if (options.style === 'handwriting' && byHand === null) {
    console.warn('Handwriting produced no strokes; falling back to typeset.', data.kind);
  }
  return byHand ?? typeset(content, options, writers);
}

function withOwnLines(data: BlockData): BlockData {
  return data.kind === 'markdown' ? { ...data, markdown: keepVerseLines(data.markdown) } : data;
}

export function roomFor({ viewport }: Surroundings, fitInside?: Rect): Size {
  if (fitInside) return { width: fitInside.width, height: fitInside.height };
  return { width: viewport.width * MAX_SHARE_OF_SCREEN, height: Infinity };
}

function widthOf({ width, originalWidth }: CompositionOptions, scale: number) {
  return originalWidth === undefined ? width : widthWithin(originalWidth / scale);
}

function widthWithin(available: number): WidthHint {
  if (available >= BLOCK_WIDTHS.wide) return 'wide';
  return available >= BLOCK_WIDTHS.medium ? 'medium' : 'narrow';
}

async function typeset(
  data: BlockData,
  options: CompositionOptions,
  writers: Writers,
): Promise<Composed> {
  const { place, maxWidth = Infinity, fitInside, surroundings, size: sizeHint } = options;
  const baseLetter = letterAt(place, surroundings);
  if (fitInside) {
    return typesetInside(data, fitInside, baseLetter, options, writers);
  }
  const targetLetter = freeLetterHeight(
    baseLetter,
    surroundings.zoom,
    sizeHint,
    options.currentLetter,
    options.scaleFactor,
  );
  const wanted = scaleFor(targetLetter);
  const room = roomFor(surroundings);
  const widest = widthWithin(Math.min(room.width, maxWidth) / wanted);
  const width = widthOf(options, wanted);
  const hint = BLOCK_WIDTHS[widest] < BLOCK_WIDTHS[width ?? 'medium'] ? widest : width;
  const { size, scale } = await sizeTyped(data, hint, wanted, room, writers);
  return {
    size,
    placeAt: (position) => ({ data, elements: [newBlock(data, size, scale, position)] }),
  };
}

async function typesetInside(
  data: BlockData,
  fitInside: Rect,
  baseLetter: number,
  options: CompositionOptions,
  writers: Writers,
): Promise<Composed> {
  const { surroundings, surroundingLetter = null, size: sizeHint, currentLetter } = options;
  const letterBounds = insideLetterBounds({
    target: fitInside,
    base: baseLetter,
    zoom: surroundings.zoom,
    surrounding: surroundingLetter,
    size: sizeHint,
    scaleFactor: options.scaleFactor,
    current: currentLetter,
  });
  const scaleBounds = {
    min: Math.max(SMALLEST_TYPED_SCALE, scaleFor(letterBounds.min)),
    max: Number.isFinite(letterBounds.max) ? letterBounds.max / USUAL_LETTER : Infinity,
  };
  const candidates = await typedCandidates(data, writers);
  const choice = fitToBox(fitInside, candidates, scaleBounds, 1, {
    preserveLines: data.kind === 'markdown' && hasExplicitLines(data.markdown),
  });
  if (!choice) {
    const { size, scale } = await sizeTyped(
      data,
      options.width,
      scaleFor(baseLetter),
      fitInside,
      writers,
    );
    return {
      size,
      placeAt: (position) => ({ data, elements: [newBlock(data, size, scale, position)] }),
    };
  }

  const scale = Math.max(SMALLEST_TYPED_SCALE, Math.floor(choice.scale * 100) / 100);
  const { width, height } = choice.natural;
  const size: Size = { width: width * scale, height: height * scale };
  return {
    size,
    fitsInside: choice.fits,
    placeAt: (position) => ({ data, elements: [newBlock(data, size, scale, position)] }),
  };
}

async function typedCandidates(data: BlockData, writers: Writers): Promise<FitCandidate[]> {
  if (writers.sizeAt) {
    const sizes = await writers.sizeAt(data, BLOCK_CANDIDATE_WIDTHS);
    return sizes.map((size) => ({ widthHint: size.width, size }));
  }
  const results: FitCandidate[] = [];
  for (const hint of TYPED_HINTS) {
    const size = await writers.size(data, hint);
    results.push({ widthHint: size.width, size });
  }
  return results;
}

export async function sizeTyped(
  data: BlockData,
  hint: WidthHint | undefined,
  wanted: number,
  room: Size,
  writers: Writers,
): Promise<{ size: Size; scale: number }> {
  const { width, height } = await writers.size(data, hint);
  const fitting = Math.min(wanted, room.width / width, room.height / height);
  const isInside = room.height < Infinity;
  const smallest = isInside
    ? SMALLEST_TYPED_SCALE
    : Math.max(SMALLEST_TYPED_SCALE, wanted * SMALLEST_SCALE);
  const scale = Math.max(SMALLEST_TYPED_SCALE, Math.min(wanted, Math.max(smallest, fitting)));
  return { size: { width: width * scale, height: height * scale }, scale };
}

export function newBlock(
  data: BlockData,
  size: Size,
  scale: number,
  { x, y }: Point,
): BlockElement {
  return {
    id: nanoid(),
    type: 'block',
    author: 'ai',
    createdAt: Date.now(),
    data,
    x,
    y,
    ...size,
    scale,
  };
}

function handAt(
  place: CompositionOptions['place'],
  surroundings: Surroundings,
  preferDefaultColor = false,
): HandwritingStyle {
  const { pen } = useToolStore.getState().styles;
  const { anchor, strokes } = place ?? { anchor: surroundings.viewport, strokes: [] };
  const letterHeight = letterAt(place, surroundings);
  const hand = {
    ...handNear(anchor, strokes, pen, letterHeight, preferDefaultColor),
    letterHeight,
  };
  const distance = place?.lines?.distance;
  if (!distance) return hand;
  const lineDistance = distance / letterHeight;
  return { ...hand, lineDistance: clamp(lineDistance, LINE_DISTANCES.min, LINE_DISTANCES.max) };
}

function styleForLetter(hand: HandwritingStyle, letterHeight: number): HandwritingStyle {
  if (letterHeight === hand.letterHeight) return hand;
  const scaled = hand.size * (letterHeight / Math.max(hand.letterHeight, 1));
  return { ...hand, size: readablePenSize(scaled, letterHeight), letterHeight };
}

function countMatrices(data: BlockData): number {
  return data.kind === 'markdown'
    ? data.markdown.split(/\\begin\{\w*(?:matrix|array)/).length - 1
    : 0;
}

async function write(
  data: BlockData,
  options: CompositionOptions,
  writers: Writers,
): Promise<Composed | null> {
  const hand = handAt(options.place, options.surroundings, options.hasExplicitColors);
  const written = options.fitInside
    ? await writeInside(data, hand, options.fitInside, options, writers)
    : await writeFree(data, hand, options, writers);
  if (!written || written.strokes.length === 0) return null;

  const { strokes, size, letterHeight } = written;
  const groupId = nanoid();
  const sourceText = describeBlock(data).trim();
  return {
    size,
    placeAt: ({ x, y }) => ({
      data,
      letterHeight,
      elements: strokes.map((stroke, index) => ({
        ...stroke,
        x: stroke.x + x,
        y: stroke.y + y,
        author: 'ai',
        groupId,
        ...(index === 0 && sourceText ? { sourceText } : {}),
      })),
    }),
  };
}

async function writeInside(
  data: BlockData,
  hand: HandwritingStyle,
  fitInside: Rect,
  options: CompositionOptions,
  writers: Writers,
) {
  const { surroundings, surroundingLetter = null, size: sizeHint, currentLetter } = options;
  const bounds = insideLetterBounds({
    target: fitInside,
    base: hand.letterHeight,
    zoom: surroundings.zoom,
    surrounding: surroundingLetter,
    size: sizeHint,
    scaleFactor: options.scaleFactor,
    current: currentLetter,
  });

  if (writers.measure) {
    const ems = data.kind === 'markdown' ? HANDWRITING_LINE_EMS : [Infinity];
    const measured = await writers.measure(data, hand, ems);
    const candidates: FitCandidate[] = measured.map((size, index) => ({
      widthHint: ems[index] ?? Infinity,
      size,
    }));
    const choice = fitToBox(fitInside, candidates, bounds, 1, {
      preserveLines: data.kind === 'markdown' && hasExplicitLines(data.markdown),
    });
    const finiteEms = ems.filter(Number.isFinite);
    const letterHeightStart = choice ? choice.scale : bounds.min;
    const lineEm = choice
      ? choice.widthHint
      : finiteEms.length > 0
        ? Math.min(...finiteEms)
        : Infinity;
    let letterHeight = letterHeightStart;
    let output = await writers.write(
      data,
      styleForLetter(hand, letterHeight),
      lineEm * letterHeight,
    );
    if (output.strokes.length === 0) return null;

    for (let pass = 0; pass < 2; pass += 1) {
      const fit = Math.min(
        1,
        fitInside.width / Math.max(output.size.width, 1),
        fitInside.height / Math.max(output.size.height, 1),
      );
      if (fit >= 1 || letterHeight <= bounds.min) break;
      const next = Math.max(bounds.min, letterHeight * fit * 0.98);
      if (next >= letterHeight) break;
      letterHeight = next;
      output = await writers.write(data, styleForLetter(hand, letterHeight), lineEm * letterHeight);
    }
    return { ...output, letterHeight };
  }

  const width = widthOf(options, scaleFor(hand.letterHeight)) ?? 'medium';
  const lineWidth = LINE_WIDTHS[countMatrices(data) > 1 ? 'wide' : width];
  const initial =
    sizeHint === 'larger'
      ? (currentLetter ?? hand.letterHeight) * SIZE_STEP
      : sizeHint === 'smaller'
        ? (currentLetter ?? hand.letterHeight) / SIZE_STEP
        : Math.min(hand.letterHeight, Math.max(12, fitInside.height * 0.45));
  let letterHeight = clamp(initial, bounds.min, bounds.max);
  let output = await writers.write(
    data,
    styleForLetter(hand, letterHeight),
    Math.min(lineWidth * letterHeight, fitInside.width),
  );
  if (output.strokes.length === 0) return null;
  for (let pass = 0; pass < 3; pass += 1) {
    const fit = Math.min(
      1,
      fitInside.width / Math.max(output.size.width, 1),
      fitInside.height / Math.max(output.size.height, 1),
    );
    if (fit >= 1 || letterHeight <= bounds.min) break;
    const next = Math.max(bounds.min, letterHeight * fit * 0.96);
    if (next >= letterHeight) break;
    letterHeight = next;
    output = await writers.write(
      data,
      styleForLetter(hand, letterHeight),
      Math.min(lineWidth * letterHeight, fitInside.width),
    );
  }
  return { ...output, letterHeight };
}

async function writeFree(
  data: BlockData,
  hand: HandwritingStyle,
  options: CompositionOptions,
  writers: Writers,
) {
  const {
    originalWidth,
    maxWidth = Infinity,
    surroundings,
    size: sizeHint,
    currentLetter,
  } = options;
  const baseHeight = freeLetterHeight(
    hand.letterHeight,
    surroundings.zoom,
    sizeHint,
    currentLetter,
    options.scaleFactor,
  );
  const width = widthOf(options, scaleFor(baseHeight)) ?? 'medium';
  const limitWidth = Math.min(roomFor(surroundings).width, maxWidth);
  const minScale = SMALLEST_SCALE;
  const writeAt = (scale: number) => {
    const letterHeight = baseHeight * scale;
    const style = styleForLetter(hand, letterHeight);

    const lineWidth = LINE_WIDTHS[countMatrices(data) > 1 ? 'wide' : width];
    const line = Math.max(lineWidth * letterHeight, originalWidth ?? 0);
    return writers.write(data, style, Math.min(line, limitWidth));
  };

  let scale = 1;
  let output = await writeAt(scale);
  if (output.strokes.length === 0) return null;
  const fit = Math.min(1, limitWidth / Math.max(output.size.width, 1));
  if (fit < 1 && scale > minScale) {
    scale = Math.max(minScale, scale * fit);
    output = await writeAt(scale);
  }
  return { ...output, letterHeight: baseHeight * scale };
}
