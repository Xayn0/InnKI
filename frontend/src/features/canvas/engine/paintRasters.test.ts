import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PdfPageElement } from '../model/types';
import type { DisplayItem } from './displayList';
import { paintRasters } from './paintRasters';
import { registerRasterProvider, type RasterElement, type RasterProvider } from './rasterProviders';

const page: PdfPageElement = {
  id: 'page',
  type: 'pdf-page',
  assetId: 'pdf',
  pageNumber: 1,
  x: 100,
  y: 0,
  width: 800,
  height: 1000,
  author: 'user',
  createdAt: 0,
};
const item: DisplayItem<RasterElement> = {
  element: page,
  opacity: 1,
  at: page,
  bounds: page,
  onPage: false,
  selected: false,
};
/** An 800x600 canvas at 400%, scrolled to 50, 200.125 on the page. */
const projection = { originX: 150, originY: 200.125, scale: 4 };
const whole = document.createElement('canvas');
const sharp = document.createElement('canvas');

function paint(provider: Partial<RasterProvider>) {
  registerRasterProvider('pdf-page', {
    getRaster: () => null,
    subscribe: () => () => {},
    ...provider,
  });
  const context = {
    canvas: { width: 800, height: 600 },
    setTransform: vi.fn(),
    fillRect: vi.fn(),
    fillText: vi.fn(),
    drawImage: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
  };
  paintRasters(context as unknown as CanvasRenderingContext2D, projection, [item]);
  return context;
}

describe('paintRasters', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('draws details of the visible part over the page, on whole pixels and without gaps', () => {
    const area = { x: 50, y: 200, width: 33.3, height: 150 };
    const next = { ...area, x: 83.3 };
    const getDetails = vi.fn(() => [area, next].map((part) => ({ image: sharp, area: part })));
    const { drawImage, setTransform } = paint({ getRaster: () => whole, getDetails });

    const visible = { x: 50, y: 200.125, width: 200, height: 150 };
    expect(getDetails).toHaveBeenCalledWith(page, visible, 4);
    // The top-left corner of the page, in device pixels.
    expect(setTransform).toHaveBeenLastCalledWith(1, 0, 0, 1, -200, -800);
    expect(drawImage.mock.calls).toEqual([
      [whole, 0, 0, 800, 1000],
      [sharp, 200, 800, 133, 600],
      [sharp, 333, 800, 133, 600],
    ]);
  });

  it('works with a provider that has no details', () => {
    expect(paint({ getRaster: () => whole }).drawImage).toHaveBeenCalledOnce();
  });

  it('says when a page cannot be displayed, but not while it is loading', () => {
    expect(paint({ hasFailed: () => false }).fillText).not.toHaveBeenCalled();
    const { fillText } = paint({ hasFailed: () => true });
    // In the middle of the visible part of the page.
    expect(fillText).toHaveBeenCalledWith('This page could not be displayed.', 150, 275.125);
  });
});
