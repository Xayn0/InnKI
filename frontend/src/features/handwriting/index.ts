/** Public API of the handwriting feature: turns content into ink, as if someone had written it. */
import type { BlockData, InkColor, Size, StrokeElement } from '@/features/canvas/model/types';

export interface HandwritingStyle {
  color: InkColor;
  /** Pen size, as in StrokeElement. */
  size: number;
  /** How hard the pen presses, from 0 to 1, which makes its line thinner or thicker. */
  pressure?: number;
  /** How far the letters lean to the right for each unit of height. A little if missing. */
  slant?: number;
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

/**
 * Measures the handwritten bounding size per unit of capital height for each candidate line width
 * (in capital heights). Mounts the source structure once without generating canvas strokes.
 */
export async function measureByHand(
  data: BlockData,
  style: Pick<HandwritingStyle, 'slant' | 'lineDistance'>,
  lineEms: readonly number[],
): Promise<Size[]> {
  const { measureBlock } = await import('./writeBlock');
  return measureBlock(data, style, lineEms);
}
