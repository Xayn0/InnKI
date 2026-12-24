/**
 * Turns what the AI wants to write into elements of a known size, either typeset in a block or by
 * hand. Both fit the size of the writing around them. Where they go is decided afterwards.
 */
import { nanoid } from 'nanoid';
import { BLOCK_WIDTHS, sizeBlock } from '@/features/blocks';
import {
  useToolStore,
  type BlockData,
  type BlockElement,
  type Point,
  type Rect,
  type Size,
} from '@/features/canvas';
import { clamp } from '@/shared/lib/clamp';
import { writeByHand, type HandwritingStyle } from '@/features/handwriting';
import type { AnswerStyle, WidthHint } from '../protocol';
import { letterAt, type Surroundings } from './blockPlacement';
import { handNear, scaleFor } from './handwritingNear';
import type { PagePlace } from './pagePlace';
import type { Result } from './PendingProposal';

/** The two ways to produce content. Replaced in tests, where nothing is rendered. */
export interface Writers {
  size: (data: BlockData, hint?: WidthHint) => Promise<Size>;
  write: typeof writeByHand;
}

export const WRITERS: Writers = { size: sizeBlock, write: writeByHand };

/** Content that still needs a position. */
export interface Composed {
  size: Size;
  placeAt: (position: Point) => Result;
}

export interface CompositionOptions {
  style: AnswerStyle;
  width?: WidthHint;
  /** How wide the original was that the result takes the place of. It then says how wide it gets. */
  originalWidth?: number;
  /** The work that the result belongs to, and the writing there. Null on an empty page. */
  place: Pick<PagePlace, 'anchor' | 'strokes' | 'lines'> | null;
  /** The room that there is for it beside or below the work. */
  maxWidth?: number;
  /** When set, wraps and scales the result to fit inside this interior rectangle. */
  fitInside?: Rect;
  surroundings: Surroundings;
}

/** Width of a handwritten line in heights of a capital letter. */
const LINE_WIDTHS: Record<WidthHint, number> = { narrow: 16, medium: 26, wide: 40 };
/** A result may take up this much of the width of the screen. */
const MAX_SHARE_OF_SCREEN = 0.85;
/** What does not fit into the width, such as a large table, is written smaller, but only a little. */
const SMALLEST_SCALE = 0.7;
const SMALLEST_INSIDE_SCALE = 0.35;
/** Whoever draws a small box wants small letters in it, down to capitals of this height. */
const SMALLEST_INSIDE_LETTER = 10;
/** Closer or wider lines are hard to read, in heights of a capital letter. */
const LINE_DISTANCES = { min: 1.6, max: 2.4 };

export async function composeResult(
  data: BlockData,
  options: CompositionOptions,
  writers: Writers,
): Promise<Composed> {
  const byHand = options.style === 'handwriting' ? await write(data, options, writers) : null;
  return byHand ?? typeset(data, options, writers);
}

/** How much paper a result may take up. The page grows downwards, so its height is free. */
export function roomFor({ viewport }: Surroundings, fitInside?: Rect): Size {
  const widest = viewport.width * MAX_SHARE_OF_SCREEN;
  return fitInside
    ? { width: Math.min(fitInside.width, widest), height: fitInside.height }
    : { width: widest, height: Infinity };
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
  const { place, maxWidth = Infinity, fitInside, surroundings } = options;
  const wanted = scaleFor(letterAt(place, surroundings));
  const room = roomFor(surroundings, fitInside);
  const widest = widthWithin(Math.min(room.width, maxWidth) / wanted);
  const width = widthOf(options, wanted);
  const hint = BLOCK_WIDTHS[widest] < BLOCK_WIDTHS[width ?? 'medium'] ? widest : width;
  const { size, scale } = await sizeTyped(data, hint, wanted, room, writers);
  return {
    size,
    placeAt: (position) => ({ data, elements: [newBlock(data, size, scale, position)] }),
  };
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
  const { originalWidth, place, maxWidth = Infinity, fitInside, surroundings } = options;
  const hand = handAt(place, surroundings);
  const width = widthOf(options, scaleFor(hand.letterHeight)) ?? 'medium';
  const room = roomFor(surroundings, fitInside);
  const limit = { ...room, width: Math.min(room.width, maxWidth) };
  const baseHeight = fitInside
    ? Math.min(hand.letterHeight, Math.max(12, fitInside.height * 0.45))
    : hand.letterHeight;
  const minScale = fitInside
    ? Math.min(SMALLEST_INSIDE_SCALE, SMALLEST_INSIDE_LETTER / Math.max(baseHeight, 1))
    : SMALLEST_SCALE;
  const writeAt = (scale: number) => {
    const style: HandwritingStyle = { ...hand, letterHeight: baseHeight * scale };
    // There is room for about four matrices next to each other, which the model joins with arrows.
    const lineWidth = LINE_WIDTHS[countMatrices(data) > 1 ? 'wide' : width];
    const line = Math.max(lineWidth * style.letterHeight, originalWidth ?? 0);
    return writers.write(data, style, Math.min(line, limit.width));
  };

  let scale = 1;
  let { strokes, size } = await writeAt(scale);
  if (strokes.length === 0) return null;
  // As on paper: whoever has a lot to write next to large letters writes smaller.
  const passes = fitInside ? 3 : 1;
  for (let pass = 0; pass < passes; pass += 1) {
    const fit = Math.min(
      1,
      limit.width / Math.max(size.width, 1),
      limit.height / Math.max(size.height, 1),
    );
    if (fit >= 1 || scale <= minScale) break;
    const nextScale = Math.max(minScale, scale * fit * (fitInside ? 0.96 : 1));
    if (nextScale >= scale) break;
    scale = nextScale;
    ({ strokes, size } = await writeAt(scale));
  }

  const groupId = nanoid();
  return {
    size,
    placeAt: ({ x, y }) => ({
      data,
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
