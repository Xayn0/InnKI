import { describe, expect, it } from 'vitest';
import { rectArea, rectContainsRect, rectUnion } from '@/features/canvas/model/geometry';
import { TILE_SIDE, tileArea, tilesAround } from './tiles';

const LETTER = { width: 816, height: 1056 };
const VISIBLE = { x: 300.3, y: 400.7, width: 170, height: 125 };

describe('tilesAround', () => {
  it('covers the visible part and some of its surroundings without overlap', () => {
    const tiles = tilesAround(LETTER, VISIBLE, 16);
    const bounds = rectUnion(tiles.map(tileArea));
    expect(bounds && rectContainsRect(bounds, VISIBLE)).toBe(true);
    const tiledArea = tiles.reduce((sum, tile) => sum + rectArea(tileArea(tile)), 0);
    expect(bounds && rectArea(bounds)).toBeCloseTo(tiledArea);
    expect(tiles.length).toBeLessThanOrEqual(6 * 5);
  });

  it('keeps the same grid while panning', () => {
    const ids = new Set(tilesAround(LETTER, VISIBLE, 16).map(({ id }) => id));
    const panned = tilesAround(LETTER, { ...VISIBLE, x: VISIBLE.x + 20 }, 16);
    expect(panned.filter(({ id }) => ids.has(id)).length).toBeGreaterThan(panned.length / 2);
  });

  it('ends at the edge of the page', () => {
    const corner = { x: 800, y: 1040, width: 16, height: 16 };
    const bounds = rectUnion(tilesAround(LETTER, corner, 16).map(({ region }) => region));
    expect(bounds && bounds.x + bounds.width).toBe(816 * 16);
    expect(bounds && bounds.y + bounds.height).toBe(1056 * 16);
  });

  it('starts with the tile in the middle', () => {
    const [first] = tilesAround(LETTER, VISIBLE, 16);
    const { x = 0, y = 0 } = first?.region ?? {};
    expect(Math.abs(x + TILE_SIDE / 2 - (300 + 85) * 16)).toBeLessThanOrEqual(TILE_SIDE);
    expect(Math.abs(y + TILE_SIDE / 2 - (400 + 62) * 16)).toBeLessThanOrEqual(TILE_SIDE);
  });
});
