import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rectContainsRect, rectUnion } from '@/features/canvas/model/geometry';
import type { ImageElement, PdfPageElement, Rect } from '@/features/canvas/model/types';
import { createRasterProvider, type RasterRenderers } from './createRasterProvider';
import type { Raster } from './raster';
import type { RenderTile } from './DetailTiles';

const base = { x: 0, y: 0, author: 'user', createdAt: 0 } as const;

function page(pageNumber: number, size = { width: 512, height: 512 }): PdfPageElement {
  const id = `page-${pageNumber}`;
  return { ...base, ...size, id, type: 'pdf-page', assetId: 'pdf', pageNumber };
}

const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

/** Renders on demand: tests decide when each render finishes or fails. */
function setup({ renderTile = vi.fn<RenderTile>() } = {}) {
  const renders: Array<{
    name: string;
    signal: AbortSignal;
    finish: () => Promise<unknown>;
    fail: () => Promise<unknown>;
  }> = [];

  const renderWhole: RasterRenderers['renderWhole'] = (element, width, signal) => {
    let resolve: (raster: Raster) => void = () => {};
    let reject: (error: Error) => void = () => {};
    const result = new Promise<Raster>((onResolve, onReject) => {
      resolve = onResolve;
      reject = onReject;
    });
    const height = Math.round((width * element.height) / element.width);
    const image = { width, height, close: () => {} } as ImageBitmap;
    renders.push({
      name: `${element.id}@${width}`,
      signal,
      finish: () => {
        resolve({ image, isFullDetail: false });
        return wait(0);
      },
      fail: () => {
        reject(new Error('render failed'));
        return wait(0);
      },
    });
    return result;
  };
  const provider = createRasterProvider({ renderWhole, renderTile });
  const names = () => renders.map((render) => render.name);
  return { provider, renders, names };
}

const widthOf = (image: CanvasImageSource | null) => (image as ImageBitmap | null)?.width;

describe('createRasterProvider', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('renders in the background and notifies when the bitmap is ready', async () => {
    const { provider, renders, names } = setup();
    const listener = vi.fn();
    provider.subscribe(listener);

    expect(provider.getRaster(page(1), 1)).toBeNull();
    await wait(0);
    expect(names()).toEqual(['page-1@512']);

    await renders[0]?.finish();
    expect(listener).toHaveBeenCalledOnce();
    expect(widthOf(provider.getRaster(page(1), 1))).toBe(512);
    await wait(1000);
    expect(renders).toHaveLength(1);
  });

  it('shows the soft bitmap while zooming and renders only the zoom level it settles on', async () => {
    const { provider, renders, names } = setup();
    provider.getRaster(page(1), 1);
    await wait(0);
    await renders[0]?.finish();

    for (const zoom of [1.5, 2, 3, 4]) {
      expect(widthOf(provider.getRaster(page(1), zoom))).toBe(512);
      await wait(50);
    }
    await wait(200);
    expect(names()).toEqual(['page-1@512', 'page-1@2048']);

    await renders[1]?.finish();
    expect(widthOf(provider.getRaster(page(1), 4))).toBe(2048);
  });

  it('renders at most two at a time, in drawing order', async () => {
    const { provider, renders, names } = setup();
    for (const number of [1, 2, 3]) provider.getRaster(page(number), 1);
    await wait(0);
    expect(names()).toEqual(['page-1@512', 'page-2@512']);
    await renders[0]?.finish();
    expect(names()).toEqual(['page-1@512', 'page-2@512', 'page-3@512']);
  });

  it('drops pages that scrolled out of view', async () => {
    const { provider, renders, names } = setup();
    for (const number of [1, 2, 3, 4]) provider.getRaster(page(number), 1);
    await wait(0);
    await wait(400);
    provider.getRaster(page(9), 1);
    await wait(0);

    expect(renders[0]?.signal.aborted).toBe(true);
    expect(renders[1]?.signal.aborted).toBe(true);
    expect(names()).toEqual(['page-1@512', 'page-2@512', 'page-9@512']);
  });

  it('keeps a slow render alive while the canvas is idle', async () => {
    const { provider, renders } = setup();
    for (const number of [1, 2, 3]) provider.getRaster(page(number), 1);
    await wait(10_000);
    await renders[0]?.finish();
    expect(renders[1]?.signal.aborted).toBe(false);
    expect(renders).toHaveLength(3);
  });

  it('asks canvases to redraw after dropping work, so another pane can request it again', async () => {
    const { provider, renders } = setup();
    provider.getRaster(page(1), 1);
    await wait(0);
    await renders[0]?.finish();

    provider.getRaster(page(2), 1); // pane B, which then stays idle
    await wait(0);
    await renders[1]?.fail();
    await wait(400);
    const listener = vi.fn();
    provider.subscribe(listener);
    provider.getRaster(page(1), 1); // pane A keeps panning over a cached page
    await wait(1000);
    expect(listener).toHaveBeenCalled();
  });

  it('gives up on a failing page after three attempts until told to retry', async () => {
    const { provider, renders } = setup();
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const listener = vi.fn();
    provider.subscribe(listener);
    provider.getRaster(page(1), 1);
    for (const attempt of [0, 1, 2]) {
      expect(provider.hasFailed?.(page(1))).toBe(false);
      await wait(5000);
      await renders[attempt]?.fail();
    }
    expect(provider.hasFailed?.(page(1))).toBe(true);
    expect(listener).toHaveBeenCalledOnce();
    provider.getRaster(page(1), 1);
    provider.getRaster(page(1), 3);
    await wait(60_000);
    expect(renders).toHaveLength(3);
    expect(logged).toHaveBeenCalledOnce();

    provider.retryFailed();
    expect(provider.hasFailed?.(page(1))).toBe(false);
    provider.getRaster(page(1), 1);
    await wait(0);
    expect(renders).toHaveLength(4);
  });

  it('settles when more is in view than the cache could hold at full size', async () => {
    const { provider, renders } = setup();
    const pages = Array.from({ length: 8 }, (_, index) =>
      page(index + 1, { width: 4000, height: 4000 }),
    );
    const draw = () => pages.map((element) => provider.getRaster(element, 1));
    provider.subscribe(() => void draw());
    draw();
    for (let round = 0; round < 40; round += 1) {
      await wait(200);
      for (const render of renders) await render.finish();
    }
    const settledCount = renders.length;
    expect(draw()).not.toContain(null);
    await wait(5000);
    expect(renders).toHaveLength(settledCount);
    expect(settledCount).toBeLessThan(20);
  });

  it('shares one bitmap between elements that show the same image', async () => {
    const { provider, renders } = setup();
    const image: ImageElement = {
      ...base,
      id: 'a',
      type: 'image',
      assetId: 'photo',
      width: 512,
      height: 512,
    };
    provider.getRaster(image, 1);
    provider.getRaster({ ...image, id: 'b', x: 900 }, 1);
    await wait(0);
    expect(renders).toHaveLength(1);
  });

  describe('getDetails', () => {
    const LETTER = { width: 816, height: 1056 };
    /** 800% zoom at devicePixelRatio 2. */
    const SCALE = 16;
    const visibleAt = (y: number) => ({ x: 300, y, width: 100, height: 64 });

    async function setupTiles() {
      const signals: AbortSignal[] = [];
      const renderTile = vi.fn<RenderTile>(async (_page, { region }, signal) => {
        signals.push(signal);
        await new Promise((resolve) => setTimeout(resolve, 30));
        const { width, height } = region;
        return { image: { width, height, close: () => {} }, isFullDetail: false };
      });
      const { provider, renders } = setup({ renderTile });
      provider.getRaster(page(1, LETTER), 1);
      await wait(0);
      await renders[0]?.finish();
      const draw = (y: number, scale = SCALE) =>
        provider.getDetails?.(page(1, LETTER), visibleAt(y), scale) ?? [];
      return { provider, renderTile, signals, draw };
    }

    it('shows tiles at exactly the resolution of the screen, and then stops rendering', async () => {
      const { renderTile, draw } = await setupTiles();
      expect(draw(200)).toEqual([]);
      await wait(2000);

      const details = draw(200);
      for (const { image, area } of details) expect(widthOf(image)).toBe(area.width * SCALE);
      const bounds = rectUnion(details.map(({ area }) => area));
      expect(bounds && rectContainsRect(bounds, visibleAt(200))).toBe(true);
      const count = renderTile.mock.calls.length;
      await wait(5000);
      expect(renderTile).toHaveBeenCalledTimes(count);
    });

    it('needs no tiles while one bitmap of the whole page is sharp enough', async () => {
      const { renderTile, draw } = await setupTiles();
      expect(draw(200, 3)).toEqual([]);
      await wait(1000);
      expect(renderTile).not.toHaveBeenCalled();
    });

    it('renders ahead of a slow pan, so its tiles are ready when they come into view', async () => {
      const { renderTile, draw } = await setupTiles();
      draw(200);
      await wait(2000);
      const count = renderTile.mock.calls.length;
      draw(212);
      await wait(2000);
      expect(renderTile.mock.calls.length).toBeGreaterThan(count);
      const covered = rectUnion(draw(224).map(({ area }) => area));
      expect(covered && rectContainsRect(covered, visibleAt(224))).toBe(true);
    });

    it('renders only the zoom level a pinch ends at', async () => {
      const { renderTile, draw } = await setupTiles();
      for (let scale = 8; scale <= SCALE; scale += 0.5) {
        draw(200, scale);
        await wait(16);
      }
      await wait(2000);
      const scales = new Set(renderTile.mock.calls.map(([, tile]) => tile.scale));
      expect(scales).toEqual(new Set([SCALE]));
    });

    it('drops tiles that scroll out of view before their turn', async () => {
      const { renderTile, draw } = await setupTiles();
      draw(100);
      await wait(100);
      for (let elapsed = 0; elapsed < 200; elapsed += 16) {
        draw(900);
        await wait(16);
      }
      await wait(2000);
      const rows = renderTile.mock.calls.map(([, tile]) => tile.region.y / SCALE);
      expect(Math.min(...rows)).toBeGreaterThan(800);
    });

    it('fills in with tiles of the previous zoom level until new ones are ready', async () => {
      const { draw } = await setupTiles();
      draw(200, 8);
      await wait(2000);
      const before = draw(200, 8).map(({ image }) => image);
      expect(draw(200).map(({ image }) => image)).toEqual(before);
      await wait(2000);
      const after = draw(200).map(({ image }) => image);
      expect(after.length).toBeGreaterThan(0);
      expect(after.some((image) => before.includes(image))).toBe(false);
    });

    it('serves two views of the same page at different zoom levels', async () => {
      const { provider, draw } = await setupTiles();
      const drawBoth = () => [draw(100, 8), draw(800, SCALE)];
      provider.subscribe(() => void drawBoth());
      drawBoth();
      await wait(10_000);
      const [first = [], second = []] = drawBoth();
      const isSharpAt = (scale: number) => (detail: { image: CanvasImageSource; area: Rect }) =>
        widthOf(detail.image) === detail.area.width * scale;
      expect(first.length > 0 && first.every(isSharpAt(8))).toBe(true);
      expect(second.length > 0 && second.every(isSharpAt(SCALE))).toBe(true);
    });

    it('settles when two views need more tiles than the budget holds', async () => {
      const { provider, renderTile } = await setupTiles();
      const poster = page(1, { width: 4000, height: 4000 });
      const drawAll = () => {
        provider.getDetails?.(poster, { x: 0, y: 0, width: 300, height: 200 }, SCALE);
        provider.getDetails?.(poster, { x: 2000, y: 0, width: 300, height: 200 }, SCALE);
      };
      provider.subscribe(drawAll);
      drawAll();
      await wait(20_000);
      const count = renderTile.mock.calls.length;
      drawAll();
      await wait(20_000);
      expect(renderTile).toHaveBeenCalledTimes(count);
    });
  });
});
