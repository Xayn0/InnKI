import { describe, expect, it, vi } from 'vitest';
import { getCanvas, type CanvasHandle, type SceneData } from '@/features/canvas';
import { block, openScene, rect, sceneOf, stroke } from '../testing/fixtures';
import { buildRunContext } from './buildRunContext';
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

describe('findRegions', () => {
  it('separates the selected strokes from the writing around them', () => {
    const line = [0, 1, 2, 3].map((i) => stroke(`s${i}`, rect(100 + i * 25, 100, 20, 30)));
    const regions = findRegions(sceneOf(...line), ['s2', 's3'], 1000);
    expect(regions.map(({ id, selected, elementIds }) => ({ id, selected, elementIds }))).toEqual([
      { id: 'ink-1', selected: true, elementIds: ['s2', 's3'] },
      { id: 'ink-2', selected: false, elementIds: ['s0', 's1'] },
    ]);
  });

  it('includes the source text of blocks', () => {
    const scene = sceneOf(block('b', rect(10, 10, 100, 50), '$x = 1$'));
    expect(findRegions(scene, [], 1000)).toEqual([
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

describe('buildRunContext', () => {
  const NEAR = rect(100, 100, 200, 30);
  const FAR = rect(100, 9000, 200, 30);
  const scene = sceneOf(stroke('near', NEAR), stroke('far', FAR));

  /** Builds the context of a document whose top is on screen. */
  async function build(content: SceneData, patch: Partial<CanvasHandle> = {}) {
    const { close } = openScene('doc', content);
    const canvas = getCanvas('doc');
    if (!canvas) throw new Error('The canvas is not open.');
    close();
    return buildRunContext({ ...canvas, ...patch }, 'Notes');
  }

  it('sends the whole document, and each region in the pixels of its own image', async () => {
    const { canvas, images } = await build(scene);
    expect(canvas).toMatchObject({ focus: 'viewport', isComplete: true });
    expect(canvas.moreSnapshots).toHaveLength(1);
    expect(canvas.regions.map(({ id, image }) => [id, image])).toEqual([
      ['ink-1', 0],
      ['ink-2', 1],
    ]);
    const [near, far] = canvas.regions;
    expect(toWorldRect(images[0]!, near!.rect)).toEqual(NEAR);
    expect(toWorldRect(images[1]!, far!.rect)).toEqual(FAR);
  });

  it('admits that parts are missing when capturing them takes too long', async () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(0);
    const { canvas } = await build(scene, {
      renderSnapshot: async (worldRect) => {
        now.mockReturnValue(60_000);
        const { width: widthPx, height: heightPx } = worldRect;
        return { imageBase64: 'aQ==', mediaType: 'image/png', worldRect, widthPx, heightPx };
      },
    });
    now.mockRestore();
    expect(canvas.moreSnapshots).toEqual([]);
    expect(canvas.isComplete).toBe(false);
    expect(canvas.regions.map(({ id }) => id)).toEqual(['ink-1']);
  });
});
