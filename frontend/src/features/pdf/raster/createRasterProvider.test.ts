import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ImageElement, PdfPageElement } from '@/features/canvas/model/types';
import { createRasterProvider } from './createRasterProvider';
import type { Raster } from './raster';

const base = { x: 0, y: 0, author: 'user', createdAt: 0 } as const;

function page(pageNumber: number, size = { width: 512, height: 512 }): PdfPageElement {
  const id = `page-${pageNumber}`;
  return { ...base, ...size, id, type: 'pdf-page', assetId: 'pdf', pageNumber };
}

const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

/** Renders on demand: tests decide when each render finishes or fails. */
function setup() {
  const renders: Array<{
    name: string;
    signal: AbortSignal;
    finish: () => Promise<unknown>;
    fail: () => Promise<unknown>;
  }> = [];

  const provider = createRasterProvider((element, width, signal) => {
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
  });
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
    provider.getRaster(page(1), 1);
    for (const attempt of [0, 1, 2]) {
      await wait(5000);
      await renders[attempt]?.fail();
    }
    provider.getRaster(page(1), 1);
    provider.getRaster(page(1), 3);
    await wait(60_000);
    expect(renders).toHaveLength(3);
    expect(logged).toHaveBeenCalledOnce();

    provider.retryFailed();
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
});
