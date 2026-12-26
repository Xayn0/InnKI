import { distanceToSegment } from '@/features/canvas/model/geometry';
import type { Point } from '@/features/canvas/model/types';
import type { PenLine } from '../pen/line';
import { followLines } from './followLines';
import { thin, type Bitmap } from './thin';

const FONT_SIZE = 72;

const SCALE = 100 / (0.72 * FONT_SIZE);
const PADDING = 12;

const TOLERANCE = 1.1;

const SOLID = 14;

export function traceText(text: string): PenLine[] | null {
  const bitmap = rasterize(text);
  if (!bitmap) return null;
  const middle = thin(bitmap);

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
