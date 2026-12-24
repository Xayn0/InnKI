/** Public API of the handwriting feature: turns content into ink, as if someone had written it. */
import type { BlockData, InkColor, Size, StrokeElement } from '@/features/canvas/model/types';

export interface HandwritingStyle {
  color: InkColor;
  /** Pen size, as in StrokeElement. */
  size: number;
  /** Height of a capital letter in world units, so the result matches the writing around it. */
  letterHeight: number;
  /** From one line to the next, in heights of a capital letter. The usual distance if missing. */
  lineDistance?: number;
}

export interface Handwriting {
  /** Ordinary strokes that can be erased, lassoed and moved. Positioned from (0, 0). */
  strokes: StrokeElement[];
  size: Size;
}

/**
 * Writes text, formulas, tables, graphs and plots by hand, wrapping lines at `maxWidth`. The same
 * input always looks the same. The code is loaded on first use.
 */
export async function writeByHand(
  data: BlockData,
  style: HandwritingStyle,
  maxWidth: number,
): Promise<Handwriting> {
  const { writeBlock } = await import('./writeBlock');
  return writeBlock(data, style, maxWidth);
}
