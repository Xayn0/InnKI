/**
 * Turns what the AI wants to write into elements of a known size, either typeset in a block or by
 * hand. Where they go is decided afterwards.
 */
import { nanoid } from 'nanoid';
import { sizeBlock } from '@/features/blocks';
import { useToolStore, type BlockData, type Point, type Rect, type Size } from '@/features/canvas';
import { writeByHand, type HandwritingStyle } from '@/features/handwriting';
import type { AnswerStyle, WidthHint } from '../protocol';
import type { Surroundings } from './blockPlacement';
import { handwritingNear } from './handwritingNear';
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
  /** How wide the original was that the result takes the place of. */
  originalWidth?: number;
  /** The writing that the result belongs to. */
  near: Rect;
  surroundings: Surroundings;
}

/** Width of a handwritten line in heights of a capital letter. */
const LINE_WIDTHS: Record<WidthHint, number> = { narrow: 16, medium: 26, wide: 40 };
/** A result may take up this much of the screen. Beyond that it is written smaller. */
const MAX_SHARE_OF_SCREEN = 0.85;
const SMALLEST_SCALE = 0.5;
/** On a page without handwriting, a capital letter is this high on the screen, in pixels. */
const DEFAULT_LETTER_PX = 22;

export async function composeResult(
  data: BlockData,
  options: CompositionOptions,
  writers: Writers,
): Promise<Composed> {
  const byHand = options.style === 'handwriting' ? await write(data, options, writers) : null;
  if (byHand) return byHand;
  const size = await writers.size(data, options.width);
  return { size, placeAt: (position) => ({ data, elements: [newBlock(data, size, position)] }) };
}

export function newBlock(data: BlockData, size: Size, { x, y }: Point) {
  return {
    id: nanoid(),
    type: 'block',
    author: 'ai',
    createdAt: Date.now(),
    data,
    x,
    y,
    ...size,
  } as const;
}

/** Null when it cannot be written by hand. It is typeset then, which is better than nothing. */
async function write(
  data: BlockData,
  { width = 'medium', originalWidth, near, surroundings }: CompositionOptions,
  writers: Writers,
): Promise<Composed | null> {
  const { scene, viewport, zoom } = surroundings;
  const pen = useToolStore.getState().styles.pen;
  const hand = handwritingNear(near, scene, { ...pen, letterHeight: DEFAULT_LETTER_PX / zoom });
  const screen = {
    width: viewport.width * MAX_SHARE_OF_SCREEN,
    height: viewport.height * MAX_SHARE_OF_SCREEN,
  };
  const writeAt = (scale: number) => {
    const style: HandwritingStyle = { ...hand, letterHeight: hand.letterHeight * scale };
    const line = Math.max(LINE_WIDTHS[width] * style.letterHeight, originalWidth ?? 0);
    return writers.write(data, style, Math.min(line, screen.width));
  };

  let { strokes, size } = await writeAt(1);
  if (strokes.length === 0) return null;
  // As on paper: whoever has a lot to write next to large letters writes smaller.
  const fit = Math.min(1, screen.width / size.width, screen.height / size.height);
  if (fit < 1) ({ strokes, size } = await writeAt(Math.max(SMALLEST_SCALE, fit)));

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
