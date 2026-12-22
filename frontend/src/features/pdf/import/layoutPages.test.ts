import { describe, expect, it } from 'vitest';
import { layoutPages } from './layoutPages';

describe('layoutPages', () => {
  const scene = layoutPages('asset-1', [
    { width: 816, height: 1056 },
    { width: 1056, height: 816 },
    { width: 816, height: 1056 },
  ]);
  const pages = scene.order.map((id) => scene.elements[id]);

  it('stacks pages with a 32 unit gap and centers narrower ones', () => {
    expect(pages.map((page) => [page?.x, page?.y])).toEqual([
      [120, 0],
      [0, 1088],
      [120, 1936],
    ]);
  });

  it('creates locked elements that point at the asset and 1-based page', () => {
    expect(pages[1]).toMatchObject({
      type: 'pdf-page',
      locked: true,
      assetId: 'asset-1',
      pageNumber: 2,
      width: 1056,
      height: 816,
    });
  });
});
