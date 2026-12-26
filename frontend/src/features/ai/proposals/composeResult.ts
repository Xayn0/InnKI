/**
 * Turns what the AI wants to write into elements of a known size, either typeset in a block or by
 * hand. Fits surrounding writing on free paper, fills drawn frames cleanly via `fitResult`, and
 * applies explicit "fill", "larger" or "smaller" size requests.
 */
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

/** The two ways to produce content. Replaced in tests, where nothing is rendered. */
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

/** Content that still needs a position. */
export interface Composed {
  size: Size;
  placeAt: (position: Point) => Result;
}

export interface CompositionOptions {
  style: AnswerStyle;
  width?: WidthHint;
  /** Explicit size preference from the model ("fill", "larger", "smaller"). */
  size?: SizeHint;
  /** Current capital height of a result being resized or redone, for relative scaling. */
  currentLetter?: number;
  /** How wide the original was that the result takes the place of. It then says how wide it gets. */
  originalWidth?: number;
  /** The work that the result belongs to, and the writing there. Null on an empty page. */
  place: Pick<PagePlace, 'anchor' | 'strokes' | 'lines'> | null;
  /** The room that there is for it beside or below the work. */
  maxWidth?: number;
  /** When set, wraps and scales the result to fit inside this interior rectangle. */
  fitInside?: Rect;
  /** Height of surrounding user writing to cap default frame filling, or null if none. */
  surroundingLetter?: number | null;
  surroundings: Surroundings;
}

/** Width of a handwritten line in heights of a capital letter. */
const LINE_WIDTHS: Record<WidthHint, number> = { narrow: 16, medium: 26, wide: 40 };
/** A result may take up this much of the width of the screen on free paper. */
const MAX_SHARE_OF_SCREEN = 0.85;
/** What does not fit into the width, such as a large table, is written smaller, but only a little. */
const SMALLEST_SCALE = 0.7;
const SMALLEST_INSIDE_LETTER = 10;
/** Closer or wider lines are hard to read, in heights of a capital letter. */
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

/** In a frame, the lines of a poem decide how large it gets, so Markdown must not join them. */
function withOwnLines(data: BlockData): BlockData {
  return data.kind === 'markdown' ? { ...data, markdown: keepVerseLines(data.markdown) } : data;
}

/** How much paper a result may take up. Inside a frame, the frame interior is the room. */
export function roomFor({ viewport }: Surroundings, fitInside?: Rect): Size {
  if (fitInside) return { width: fitInside.width, height: fitInside.height };
  return { width: viewport.width * MAX_SHARE_OF_SCREEN, height: Infinity };
}

/** The hint for a result that is as wide as the original. */
function widthOf({ width, originalWidth }: CompositionOptions, scale: number) {
  return originalWidth === undefined ? width : widthWithin(originalWidth / scale);
}

/** The widest block that takes no more room than there is. */
function widthWithin(available: number): WidthHint {
  if (available >= BLOCK_WIDTHS.wide) return 'wide';
  return available >= BLOCK_WIDTHS.medium ? 'medium' : 'narrow';
}

/* ------------------------------------------- Typeset ------------------------------------------- */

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
    current: currentLetter,
  });
  const scaleBounds = {
    min: scaleFor(letterBounds.min),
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
  // Floor to two decimals so rounding never pushes a block past the drawn frame border.
  const scale = Math.max(0.1, Math.floor(choice.scale * 100) / 100);
  const { width, height } = choice.natural;
  const size: Size = { width: width * scale, height: height * scale };
  return {
    size,
    placeAt: (position) => ({ data, elements: [newBlock(data, size, scale, position)] }),
  };
}

/** A block may be wider or narrower than asked for, so what counts is the width it really has. */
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

/** The size of a block at the `wanted` scale, or a little smaller if there is not enough room. */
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
  const smallest = isInside ? scaleFor(SMALLEST_INSIDE_LETTER) : wanted * SMALLEST_SCALE;
  const scale = Math.min(wanted, Math.max(smallest, fitting));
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

/* ------------------------------------------- By hand ------------------------------------------- */

/** How the user writes at a place, for the lines that are added there. */
function handAt(place: CompositionOptions['place'], surroundings: Surroundings): HandwritingStyle {
  const { pen } = useToolStore.getState().styles;
  const { anchor, strokes } = place ?? { anchor: surroundings.viewport, strokes: [] };
  const letterHeight = letterAt(place, surroundings);
  const hand = { ...handNear(anchor, strokes, pen, letterHeight), letterHeight };
  const distance = place?.lines?.distance;
  if (!distance) return hand;
  const lineDistance = distance / letterHeight;
  return { ...hand, lineDistance: clamp(lineDistance, LINE_DISTANCES.min, LINE_DISTANCES.max) };
}

function styleForLetter(hand: HandwritingStyle, letterHeight: number): HandwritingStyle {
  if (letterHeight <= hand.letterHeight) return { ...hand, letterHeight };
  const scaled = hand.size * (letterHeight / Math.max(hand.letterHeight, 1));
  return { ...hand, size: readablePenSize(scaled, letterHeight), letterHeight };
}

function countMatrices(data: BlockData): number {
  return data.kind === 'markdown'
    ? data.markdown.split(/\\begin\{\w*(?:matrix|array)/).length - 1
    : 0;
}

/** Null when it cannot be written by hand. It is typeset then, which is better than nothing. */
async function write(
  data: BlockData,
  options: CompositionOptions,
  writers: Writers,
): Promise<Composed | null> {
  const hand = handAt(options.place, options.surroundings);
  const written = options.fitInside
    ? await writeInside(data, hand, options.fitInside, options, writers)
    : await writeFree(data, hand, options, writers);
  if (!written || written.strokes.length === 0) return null;

  const { strokes, size, letterHeight } = written;
  const groupId = nanoid();
  return {
    size,
    placeAt: ({ x, y }) => ({
      data,
      letterHeight,
      elements: strokes.map((stroke) => ({
        ...stroke,
        x: stroke.x + x,
        y: stroke.y + y,
        author: 'ai',
        groupId,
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
    // Pen thickness or curve sway can overshoot the unit-scale estimate by a few percent; shrink
    // with the exact same lineEm so line breaks stay put and nothing crosses the border.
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

  // Fallback for mocked writers in unit tests without `measure`.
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
  );
  const width = widthOf(options, scaleFor(baseHeight)) ?? 'medium';
  const limitWidth = Math.min(roomFor(surroundings).width, maxWidth);
  const minScale = SMALLEST_SCALE;
  const writeAt = (scale: number) => {
    const letterHeight = baseHeight * scale;
    const style = styleForLetter(hand, letterHeight);
    // There is room for about four matrices next to each other, which the model joins with arrows.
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
