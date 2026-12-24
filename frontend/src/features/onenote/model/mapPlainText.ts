/** Paragraphs without any format as text on the canvas. */
import type { Point, Size, TextElement } from '@/features/canvas';
import { clamp } from '@/shared/lib/clamp';
import { mapPenColor } from './color';
import { newElement } from './newElement';
import type { ParsedParagraph } from './parsedSection';
import { POINT, round } from './units';

const FONT_SIZES = { min: 14, max: 32 };
const USUAL_FONT_SIZE_PT = 11;
const LINE_HEIGHT = 1.4;
/** Of an average letter, compared to the font size. */
const LETTER_WIDTH = 0.56;
const MIN_WIDTH = 60;

/** Empty if there is nothing to read. */
export function mapPlainText(
  paragraphs: readonly ParsedParagraph[],
  at: Point,
  maxWidth: number,
): TextElement[] {
  const text = paragraphs
    .map(({ runs }) => runs.map((run) => run.text).join(''))
    .join('\n')
    .trim();
  if (!text) return [];

  const [paragraph] = paragraphs;
  const [run] = paragraph?.runs ?? [];
  const points = run?.font_size_pt ?? paragraph?.font_size_pt ?? USUAL_FONT_SIZE_PT;
  const fontSize = round(clamp(points * POINT, FONT_SIZES.min, FONT_SIZES.max));
  const { width, height } = estimateSize(text, fontSize, maxWidth);
  return [
    {
      ...newElement(),
      type: 'text',
      x: round(at.x),
      y: round(at.y),
      width: round(width),
      height: round(height),
      text,
      fontSize,
      color: mapPenColor(run?.color ?? null),
    },
  ];
}

function estimateSize(text: string, fontSize: number, maxWidth: number): Size {
  const widths = text.split('\n').map((line) => line.length * fontSize * LETTER_WIDTH);
  const longest = widths.reduce((max, width) => Math.max(max, width), 0);
  const lines = widths.reduce((sum, width) => sum + Math.max(1, Math.ceil(width / maxWidth)), 0);
  return {
    width: clamp(longest + 12, MIN_WIDTH, maxWidth),
    height: lines * fontSize * LINE_HEIGHT + 4,
  };
}
