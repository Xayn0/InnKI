import { describe, expect, it } from 'vitest';
import {
  rectBottom,
  rectContainsRect,
  rectDistance,
  rectRight,
  rectsIntersect,
} from '../model/geometry';
import type { Rect } from '../model/types';
import { findPlacement, type PlacementRequest, type PlacementSide } from './findPlacement';

const anchor: Rect = { x: 400, y: 300, width: 200, height: 40 };
const size = { width: 300, height: 180 };

function place(request: Partial<PlacementRequest> = {}): Rect {
  const full = { anchor, size, obstacles: [], preferred: 'right' as const, ...request };
  return { ...findPlacement(full), ...full.size };
}

/** Small deterministic generator, so a failing case can be reproduced. */
function randomNumbers(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
}

describe('findPlacement on empty paper', () => {
  it('uses the requested side, aligned with the anchor, one gap away', () => {
    expect(place({ preferred: 'right' })).toMatchObject({ x: 624, y: 300 });
    expect(place({ preferred: 'below' })).toMatchObject({ x: 400, y: 364 });
    expect(place({ preferred: 'left' })).toMatchObject({ x: 76, y: 300 });
    expect(place({ preferred: 'above' })).toMatchObject({ x: 400, y: 96 });
  });

  it('picks a side by shape when asked to: tall goes right, wide goes below', () => {
    expect(place({ preferred: 'auto', size: { width: 200, height: 400 } }).x).toBe(624);
    expect(place({ preferred: 'auto', size: { width: 600, height: 120 } }).y).toBe(364);
  });

  it('honors a custom gap', () => {
    expect(place({ gap: 10 })).toMatchObject({ x: 610, y: 300 });
  });
});

describe('findPlacement around obstacles', () => {
  it('slides along the requested side before giving it up', () => {
    // Blocks the aligned spot, but the content still fits on the right a bit higher up.
    const below = { x: 620, y: 330, width: 400, height: 500 };
    const spot = place({ obstacles: [below] });
    expect(spot.x).toBe(624);
    expect(rectBottom(spot)).toBeLessThanOrEqual(below.y - 24 + 0.01);
  });

  it('switches sides rather than jumping over a large neighbor', () => {
    const neighbor = { x: 620, y: 0, width: 900, height: 900 };
    const spot = place({ obstacles: [neighbor] });
    expect(rectRight(spot)).toBeLessThan(neighbor.x);
    expect(rectDistance(anchor, spot)).toBeCloseTo(24);
  });

  it('leaves the work on the next lines alone', () => {
    const lines = [1, 2, 3, 4].map((n) => ({ ...anchor, y: anchor.y + n * 60 }));
    const spot = place({ obstacles: lines, preferred: 'below' });
    // Below is taken by the following lines, so the result goes beside the anchor instead.
    expect(spot.x).toBeGreaterThanOrEqual(rectRight(anchor) + 24);
    expect(rectDistance(anchor, spot)).toBeCloseTo(24);
  });

  it('gets out of a page that contains the anchor', () => {
    const page = { x: 0, y: 0, width: 800, height: 1100 };
    const spot = place({ obstacles: [page] });
    expect(spot).toMatchObject({ x: 824, y: 300 });
  });

  it('still finds a spot when the anchor is walled in', () => {
    const walls = [
      { x: 300, y: 200, width: 400, height: 20 },
      { x: 300, y: 420, width: 400, height: 20 },
      { x: 300, y: 200, width: 20, height: 240 },
      { x: 680, y: 200, width: 20, height: 240 },
    ];
    const spot = place({ obstacles: walls });
    for (const wall of walls) expect(rectDistance(spot, wall)).toBeGreaterThanOrEqual(23.99);
  });
});

describe('findPlacement and the viewport', () => {
  it('chooses another side when the requested one is offscreen', () => {
    const viewport = { x: 0, y: 0, width: 700, height: 800 };
    const spot = place({ viewport });
    expect(rectContainsRect(viewport, spot)).toBe(true);
  });

  it('gives up the requested side when the content would be cut off there', () => {
    // Three quarters of it would fit on the right.
    const viewport = { x: 380, y: 200, width: 470, height: 800 };
    const spot = place({ viewport });
    expect(spot.y).toBe(364);
    expect(rectContainsRect(viewport, spot)).toBe(true);
  });

  it('slides up to stay visible near the bottom edge', () => {
    const viewport = { x: 0, y: 0, width: 1200, height: 400 };
    const spot = place({ viewport });
    expect(spot.x).toBe(624);
    expect(rectBottom(spot)).toBeLessThanOrEqual(400);
  });

  it('prefers staying close over an offscreen anchor being visible', () => {
    const viewport = { x: 5000, y: 5000, width: 800, height: 600 };
    expect(rectDistance(anchor, place({ viewport }))).toBeCloseTo(24);
  });
});

describe('findPlacement on crowded paper', () => {
  const sides: PlacementSide[] = ['auto', 'right', 'below', 'left', 'above'];

  it('never overlaps anything and always gives the same answer', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const random = randomNumbers(seed);
      const obstacles = Array.from({ length: 60 }, () => ({
        x: random() * 1600 - 300,
        y: random() * 1200 - 300,
        width: 10 + random() * 220,
        height: 10 + random() * 160,
      }));
      const request: PlacementRequest = {
        anchor,
        obstacles,
        size: { width: 80 + random() * 500, height: 40 + random() * 400 },
        preferred: sides[seed % sides.length] ?? 'auto',
        viewport: { x: 0, y: 0, width: 1200, height: 800 },
      };
      const spot = { ...findPlacement(request), ...request.size };
      for (const obstacle of [anchor, ...obstacles]) {
        expect(rectsIntersect(spot, obstacle)).toBe(false);
        expect(rectDistance(spot, obstacle)).toBeGreaterThanOrEqual(23.99);
      }
      expect(findPlacement(structuredClone(request))).toEqual({ x: spot.x, y: spot.y });
    }
  });
});
