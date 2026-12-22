import { describe, expect, it } from 'vitest';
import { rectContainsRect } from '@/features/canvas';
import { block, page, rect, sceneOf, stroke } from '../testing/fixtures';
import { chooseView } from './chooseView';
import { findRegions } from './findRegions';
import { toPixelRect, toVisiblePixels, toWorldRect } from './pixelMapping';

describe('pixel mapping', () => {
  // 800 x 400 world units shown in 400 x 200 pixels.
  const mapping = { worldRect: rect(100, -50, 800, 400), widthPx: 400, heightPx: 200 };

  it('converts world to pixels and back', () => {
    const world = rect(300, 50, 40, 20);
    expect(toPixelRect(mapping, world)).toEqual(rect(100, 50, 20, 10));
    expect(toWorldRect(mapping, rect(100, 50, 20, 10))).toEqual(world);
  });

  it('clips to the image and reports what is outside of it', () => {
    expect(toVisiblePixels(mapping, rect(0, -50, 200, 100))).toEqual(rect(0, 0, 50, 50));
    expect(toVisiblePixels(mapping, rect(2000, 0, 10, 10))).toBeNull();
  });
});

describe('chooseView', () => {
  const viewport = rect(0, 0, 1000, 800);

  it('shows a selection with its surroundings', () => {
    const selected = rect(300, 300, 50, 30);
    const view = chooseView(sceneOf(stroke('a', selected)), ['a'], viewport);
    expect(view.focus).toBe('selection');
    expect(rectContainsRect(view.region, rect(150, 150, 350, 330))).toBe(true);
  });

  it('cuts empty paper off the viewport', () => {
    const { focus, region } = chooseView(
      sceneOf(stroke('a', rect(400, 300, 100, 50))),
      [],
      viewport,
    );
    expect(focus).toBe('viewport');
    expect(region.width).toBeLessThan(500);
    expect(rectContainsRect(viewport, region)).toBe(true);
  });

  it('shows the content when the viewport is empty but the document is not', () => {
    const { region } = chooseView(sceneOf(stroke('a', rect(5000, 5000, 100, 50))), [], viewport);
    expect(rectContainsRect(region, rect(5000, 5000, 100, 50))).toBe(true);
  });

  it('shows only the nearest part of a very long document', () => {
    const pages = [page('1', rect(3000, 0, 800, 50_000))];
    const { region } = chooseView(sceneOf(...pages), [], rect(0, 20_000, 1000, 800));
    expect(region.height).toBeLessThanOrEqual(3000);
    expect(region.y).toBeGreaterThan(15_000);
    expect(region.y).toBeLessThan(21_000);
  });

  it('shows the viewport of an empty document', () => {
    expect(chooseView(sceneOf(), [], viewport).region).toEqual(viewport);
  });
});

describe('findRegions', () => {
  const area = rect(0, 0, 1000, 1000);

  it('separates the selected strokes from the writing around them', () => {
    const line = [0, 1, 2, 3].map((i) => stroke(`s${i}`, rect(100 + i * 25, 100, 20, 30)));
    const regions = findRegions(sceneOf(...line), ['s2', 's3'], area);
    expect(regions.map(({ id, selected, elementIds }) => ({ id, selected, elementIds }))).toEqual([
      { id: 'ink-1', selected: true, elementIds: ['s2', 's3'] },
      { id: 'ink-2', selected: false, elementIds: ['s0', 's1'] },
    ]);
  });

  it('includes the source text of blocks and leaves out what is not in view', () => {
    const scene = sceneOf(
      block('b', rect(10, 10, 100, 50), '$x = 1$'),
      block('far', rect(5000, 10, 100, 50)),
    );
    expect(findRegions(scene, [], area)).toEqual([
      {
        id: 'b',
        kind: 'block',
        elementIds: ['b'],
        bounds: rect(10, 10, 100, 50),
        selected: false,
        content: '$x = 1$',
      },
    ]);
  });
});
