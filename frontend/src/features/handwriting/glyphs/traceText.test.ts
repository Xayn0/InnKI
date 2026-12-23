import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PenLine } from '../pen/line';
import { traceText } from './traceText';

/** Stands in for the browser's text rendering, which jsdom does not have. */
function drawInstead(isInk: (x: number, y: number) => boolean): void {
  const context = {
    measureText: () => ({ width: 60 }),
    fillText: () => {},
    getImageData: (_x: number, _y: number, width: number, height: number) => ({
      width,
      height,
      data: Uint8ClampedArray.from({ length: 4 * width * height }, (_, index) => {
        const pixel = Math.floor(index / 4);
        return isInk(pixel % width, Math.floor(pixel / width)) ? 255 : 0;
      }),
    }),
  };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never);
}

function sizeOf({ points }: PenLine) {
  const xs = points.map(({ x }) => x);
  const ys = points.map(({ y }) => y);
  return {
    width: Math.max(...xs) - Math.min(...xs),
    height: Math.max(...ys) - Math.min(...ys),
  };
}

describe('traceText', () => {
  afterEach(() => vi.restoreAllMocks());

  it('finds the line in the middle of a thick stroke', () => {
    drawInstead((x, y) => x >= 20 && x < 27 && y >= 20 && y < 80);
    const [line, ...rest] = traceText('x') ?? [];
    expect(rest).toEqual([]);
    expect(line!.points.length).toBeLessThan(6);
    expect(sizeOf(line!).width).toBeLessThan(8);
    expect(sizeOf(line!).height).toBeGreaterThan(90);
  });

  it('goes straight on where two strokes cross', () => {
    const isVertical = (x: number, y: number) => Math.abs(x - 40) < 3 && y > 20 && y < 80;
    const isHorizontal = (x: number, y: number) => Math.abs(y - 50) < 3 && x > 10 && x < 70;
    drawInstead((x, y) => isVertical(x, y) || isHorizontal(x, y));
    const sizes = (traceText('x') ?? []).map(sizeOf);
    expect(sizes).toHaveLength(2);
    for (const { width, height } of sizes) {
      expect(Math.max(width, height)).toBeGreaterThan(90);
      expect(Math.min(width, height)).toBeLessThan(15);
    }
  });

  it('draws the outline of a solid shape', () => {
    drawInstead((x, y) => Math.hypot(x - 42, y - 50) < 24);
    const [line, ...rest] = traceText('x') ?? [];
    expect(rest).toEqual([]);
    expect(sizeOf(line!).width).toBeGreaterThan(80);
    expect(sizeOf(line!).height).toBeGreaterThan(80);
  });

  it('gives up where there is nothing to see', () => {
    drawInstead(() => false);
    expect(traceText('x')).toBeNull();
  });
});
