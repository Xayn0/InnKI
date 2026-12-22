import { describe, expect, it, vi } from 'vitest';
import { RasterCache } from './RasterCache';
import type { Raster } from './raster';

/** A square bitmap, so its size in bytes is 4 * width². */
function bitmap(width: number, isFullDetail = false) {
  const close = vi.fn();
  const raster: Raster = { image: { width, height: width, close }, isFullDetail };
  return { raster, close };
}

const ROOMY = 1_000_000_000;

describe('RasterCache', () => {
  it('returns a softer bitmap until a sharp one is added', () => {
    const cache = new RasterCache(ROOMY);
    const soft = bitmap(100).raster;
    const sharp = bitmap(400).raster;
    expect(cache.find('page', 400)).toBeNull();

    cache.add('page', 100, soft);
    expect(cache.find('page', 400)).toEqual({ image: soft.image, isSharp: false });

    cache.add('page', 400, sharp);
    expect(cache.find('page', 400)).toEqual({ image: sharp.image, isSharp: true });
    expect(cache.find('page', 100)).toEqual({ image: soft.image, isSharp: true });
  });

  it('prefers the widest bitmap when all are too small', () => {
    const cache = new RasterCache(ROOMY);
    const [small, large] = [bitmap(100).raster, bitmap(200).raster];
    cache.add('page', 200, large);
    cache.add('page', 100, small);
    expect(cache.find('page', 800)?.image).toBe(large.image);
  });

  it('accepts a bitmap up to twice as wide, but not wider', () => {
    const cache = new RasterCache(ROOMY);
    cache.add('page', 400, bitmap(400).raster);
    expect(cache.find('page', 200)?.isSharp).toBe(true);
    expect(cache.find('page', 199)?.isSharp).toBe(false);
  });

  it('treats a bitmap with all of the source detail as sharp at any larger width', () => {
    const cache = new RasterCache(ROOMY);
    cache.add('photo', 400, bitmap(300, true).raster);
    expect(cache.find('photo', 1600)?.isSharp).toBe(true);
  });

  it('releases the least recently used bitmaps when over budget', () => {
    const cache = new RasterCache(2 * 4 * 100 * 100);
    const [a, b, c] = [bitmap(100), bitmap(100), bitmap(100)];
    cache.add('a', 100, a.raster);
    cache.add('b', 100, b.raster);
    cache.find('a', 100);
    cache.add('c', 100, c.raster);

    expect(b.close).toHaveBeenCalledOnce();
    expect(cache.find('b', 100)).toBeNull();
    expect(cache.find('a', 100)).not.toBeNull();
    expect(cache.find('c', 100)).not.toBeNull();
  });

  it('keeps the newest bitmap even when it alone exceeds the budget', () => {
    const cache = new RasterCache(10);
    const huge = bitmap(100);
    cache.add('page', 100, huge.raster);
    expect(huge.close).not.toHaveBeenCalled();
    expect(cache.find('page', 100)?.isSharp).toBe(true);
  });
});
