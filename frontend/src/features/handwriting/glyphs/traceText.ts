/**
 * The last resort for characters that nobody has drawn a glyph for, such as Arabic, Chinese or a rare
 * symbol: sets them in the browser's own font and finds the line in the middle of the letters.
 * It looks a little stiff next to the rest, but nothing is lost.
 */
import { distanceToSegment } from '@/features/canvas/model/geometry';
import type { Point } from '@/features/canvas/model/types';
import type { PenLine } from '../pen/line';
import { followLines } from './followLines';
import { thin, type Bitmap } from './thin';

const FONT_SIZE = 72;
/** Height of a capital in that font, which stands for 100 units of a glyph. */
const SCALE = 100 / (0.72 * FONT_SIZE);
const PADDING = 12;
/** How far (in pixels) the line may be from the points that are left out. */
const TOLERANCE = 1.1;
/** Shapes that are thicker than this (in pixels) are not letters but, for example, an emoji. */
const SOLID = 14;

/** The text as lines in glyph units, or null where nothing can be drawn, as in tests. */
export function traceText(text: string): PenLine[] | null {
  const bitmap = rasterize(text);
  if (!bitmap) return null;
  const middle = thin(bitmap);
  // Of a solid shape such as a heart, the outline says more than the middle.
  const isSolid = inkIn(bitmap) > SOLID * inkIn(middle);
  const lines = followLines(isSolid ? thin(edgeOf(bitmap)) : middle).map((path) => ({
    points: simplify(path).map(({ x, y }) => ({
      x: (x - PADDING) * SCALE,
      y: (y - PADDING - FONT_SIZE) * SCALE,
    })),
  }));
  return lines.length > 0 ? lines : null;
}

function rasterize(text: string): Bitmap | null {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return null;
  const font = `${FONT_SIZE}px system-ui, sans-serif`;
  context.font = font;
  canvas.width = Math.ceil(context.measureText(text).width) + 2 * PADDING;
  canvas.height = Math.ceil(1.5 * FONT_SIZE) + 2 * PADDING;
  // Resizing has reset the context.
  context.font = font;
  context.fillText(text, PADDING, PADDING + FONT_SIZE);
  const { width, height, data } = context.getImageData(0, 0, canvas.width, canvas.height);
  const pixels = Uint8Array.from({ length: width * height }, (_, index) =>
    (data[4 * index + 3] ?? 0) > 110 ? 1 : 0,
  );
  return { width, height, pixels };
}

function inkIn({ pixels }: Bitmap): number {
  return pixels.reduce((sum, pixel) => sum + pixel, 0);
}

function edgeOf({ width, height, pixels }: Bitmap): Bitmap {
  const isInside = (index: number) =>
    [1, -1, width, -width].every((offset) => pixels[index + offset]);
  return {
    width,
    height,
    pixels: pixels.map((pixel, index) => (pixel && !isInside(index) ? 1 : 0)),
  };
}

/** Keeps only the points that matter for the shape (Ramer-Douglas-Peucker). */
function simplify(path: readonly Point[]): Point[] {
  const [first, last] = [path[0], path.at(-1)];
  if (!first || !last || path.length < 3) return [...path];
  let farthest = 0;
  let most = 0;
  path.forEach((point, index) => {
    const away = distanceToSegment(point, first, last);
    if (away > most) [farthest, most] = [index, away];
  });
  if (most <= TOLERANCE) return [first, last];
  return [...simplify(path.slice(0, farthest + 1)), ...simplify(path.slice(farthest)).slice(1)];
}
