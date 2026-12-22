import { describe, expect, it } from 'vitest';
import { chooseRasterWidth } from './raster';

const LETTER = { width: 816, height: 1056 };
const NO_LIMIT = Number.MAX_SAFE_INTEGER;

describe('chooseRasterWidth', () => {
  it('rounds up to a bucket, so the raster is never softer than the screen', () => {
    expect(chooseRasterWidth(LETTER, 1, NO_LIMIT)).toBe(1024);
    expect(chooseRasterWidth(LETTER, 2, NO_LIMIT)).toBe(2048);
  });

  it('reuses one width for small zoom changes', () => {
    const widths = [0.9, 0.95, 1, 1.1, 1.2].map((scale) =>
      chooseRasterWidth(LETTER, scale, NO_LIMIT),
    );
    expect(new Set(widths)).toEqual(new Set([1024]));
  });

  it('does not round up when the screen needs exactly one bucket', () => {
    expect(chooseRasterWidth({ width: 512, height: 512 }, 2, NO_LIMIT)).toBe(1024);
  });

  it('stays within the pixel limit at high zoom', () => {
    const width = chooseRasterWidth(LETTER, 16, 12_000_000);
    const height = (width * 1056) / 816;
    expect(width * height).toBeLessThanOrEqual(12_000_000);
    expect(width * height).toBeGreaterThan(11_900_000);
  });

  it('limits the long side of extreme shapes', () => {
    expect(chooseRasterWidth({ width: 100, height: 10_000 }, 8, NO_LIMIT)).toBe(81);
    expect(chooseRasterWidth({ width: 10_000, height: 100 }, 8, NO_LIMIT)).toBe(8192);
  });

  it('never returns an empty bitmap', () => {
    expect(chooseRasterWidth({ width: 1, height: 100_000 }, 0.1, NO_LIMIT)).toBe(1);
  });
});
