import type { BlockData, InkColor, Size, StrokeElement } from '@/features/canvas/model/types';

export interface HandwritingStyle {
  color: InkColor;

  size: number;

  pressure?: number;

  slant?: number;

  letterHeight: number;

  lineDistance?: number;
}

export interface Handwriting {
  strokes: StrokeElement[];
  size: Size;
}

export async function writeByHand(
  data: BlockData,
  style: HandwritingStyle,
  maxWidth: number,
): Promise<Handwriting> {
  const { writeBlock } = await import('./writeBlock');
  return writeBlock(data, style, maxWidth);
}

export async function measureByHand(
  data: BlockData,
  style: Pick<HandwritingStyle, 'slant' | 'lineDistance'>,
  lineEms: readonly number[],
): Promise<Size[]> {
  const { measureBlock } = await import('./writeBlock');
  return measureBlock(data, style, lineEms);
}

export { drawOverlaySketch, drawSketch, type OverlayMapping } from './drawing/drawSketch';
