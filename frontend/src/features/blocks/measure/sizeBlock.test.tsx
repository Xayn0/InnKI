import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BlockData } from '@/features/canvas/model/types';
import { BLOCK_WIDTHS } from '../blockWidths';
import { sizeBlockAt } from './sizeBlock';

/** How wide the content of the block would like to be. jsdom has no layout, so the test plays it. */
let contentWidth: number;

beforeEach(() => {
  const frameWidth = (container: Element) => {
    const { width, maxWidth } = (container.firstElementChild as HTMLElement).style;
    return width === 'max-content'
      ? Math.min(contentWidth, parseFloat(maxWidth))
      : parseFloat(width);
  };
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    const width = frameWidth(this);
    return new DOMRect(0, 0, width, Math.ceil(contentWidth / width) * 30);
  });
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return frameWidth(this.closest('[style*="position: absolute"]')!);
  });
  vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    const isWide = this.className === 'markdown-table';
    return isWide ? contentWidth * parseFloat(this.style.fontSize || '1') : 0;
  });
});

afterEach(() => vi.restoreAllMocks());

const TABLE: BlockData = { kind: 'markdown', markdown: '| n | f |\n|---|---|\n| 1 | 2 |' };

describe('sizeBlockAt', () => {
  it('has a size for every different width of a text', async () => {
    contentWidth = 700;
    const text: BlockData = { kind: 'markdown', markdown: 'A long paragraph' };
    expect(await sizeBlockAt(text, [140, 320, 720, 900])).toEqual([
      { width: 140, height: 150 },
      { width: 320, height: 90 },
      { width: 700, height: 30 },
    ]);
  });

  it('leaves out widths that would make a table tiny', async () => {
    contentWidth = 700;
    const sizes = await sizeBlockAt(TABLE, [140, 320, 480, 600, 720, 900]);
    expect(sizes.map(({ width }) => width)).toEqual([600, 700]);
  });

  it('takes what there is when a table is too wide for all of them', async () => {
    contentWidth = 2000;
    const sizes = await sizeBlockAt(TABLE, [480, 900]);
    expect(sizes.map(({ width }) => width)).toEqual([480, 900]);
  });

  it('has one size for a plot, which does not wrap', async () => {
    contentWidth = 700;
    const plot: BlockData = {
      kind: 'plot',
      plot: {
        xLabel: 'x',
        xRange: [0, 1],
        series: [
          {
            label: 'x',
            points: [
              [0, 0],
              [1, 1],
            ],
          },
        ],
      },
    };
    const sizes = await sizeBlockAt(plot, [140, 320, 480]);
    expect(sizes.map(({ width }) => width)).toEqual([BLOCK_WIDTHS.medium]);
  });
});
