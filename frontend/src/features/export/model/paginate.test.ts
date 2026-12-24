import { describe, expect, it } from 'vitest';
import type { ImageElement, StrokeElement } from '@/features/canvas';
import { paginate } from './paginate';

function stroke(id: string, x: number, y: number, width: number, height: number): StrokeElement {
  return {
    id,
    type: 'stroke',
    author: 'user',
    createdAt: 0,
    x,
    y,
    width,
    height,
    tool: 'pen',
    color: 'ink.default',
    size: 2,
    points: [],
    simulatePressure: false,
  };
}

/** A line of two letters, the second with a tail that reaches into the next line. */
function line(index: number, distance = 40): StrokeElement[] {
  const y = index * distance;
  return [stroke(`a${index}`, 0, y, 20, 30), stroke(`g${index}`, 30, y + 8, 20, 38)];
}

function picture(id: string, y: number, height: number): ImageElement {
  return {
    id,
    type: 'image',
    author: 'user',
    createdAt: 0,
    x: 0,
    y,
    width: 100,
    height,
    assetId: 'asset',
  };
}

const lines = (count: number, distance?: number) =>
  Array.from({ length: count }, (_, index) => line(index, distance)).flat();

describe('paginate', () => {
  it('breaks between lines, even where their letters reach into each other', () => {
    const pages = paginate(lines(10), 130);

    expect(pages.map(({ ids }) => ids.toSorted())).toEqual([
      ['a0', 'a1', 'a2', 'g0', 'g1', 'g2'],
      ['a3', 'a4', 'a5', 'g3', 'g4', 'g5'],
      ['a6', 'a7', 'a8', 'g6', 'g7', 'g8'],
      ['a9', 'g9'],
    ]);
    expect(pages.every(({ cutIds }) => cutIds.length === 0)).toBe(true);
  });

  it('starts a page with its first content, leaving large gaps out', () => {
    const pages = paginate([...line(0), stroke('far', 0, 5000, 20, 30)], 200);

    expect(pages.map(({ top }) => top)).toEqual([0, 5000]);
  });

  it('breaks into a wider gap near the end of a page', () => {
    // Six lines, a paragraph gap, two more lines of which only one would still fit.
    const second = lines(2, 50).map((s) => ({ ...s, id: `${s.id}+`, y: s.y + 340 }));
    const paragraphs = [...lines(6, 50), ...second];

    const [first] = paginate(paragraphs, 390);

    expect(first?.ids).not.toContain('a0+');
    expect(first?.ids).toContain('a5');
  });

  it('keeps a picture on one page', () => {
    const pages = paginate([...line(0), picture('photo', 100, 150)], 200);

    expect(pages.map(({ ids }) => ids)).toEqual([['a0', 'g0'], ['photo']]);
  });

  it('keeps a picture together with the lines beside it', () => {
    const pages = paginate(
      [...lines(2), picture('photo', 90, 100), stroke('beside', 200, 150, 20, 30)],
      150,
    );

    expect(pages[1]?.ids).toEqual(['photo', 'beside']);
  });

  it('shrinks what is a little taller than a page', () => {
    const [page] = paginate([picture('photo', 0, 240)], 200);

    expect(page).toEqual({ top: 0, height: 240, ids: ['photo'], cutIds: [] });
  });

  it('cuts what is much taller than a page', () => {
    const pages = paginate([picture('photo', 0, 500)], 200);

    expect(pages.map(({ top, height }) => [top, height])).toEqual([
      [0, 200],
      [200, 200],
      [400, 100],
    ]);
    expect(pages.every(({ cutIds }) => cutIds.includes('photo'))).toBe(true);
  });

  it('does not let a line down the whole page glue the writing together', () => {
    const rule = stroke('rule', 100, 0, 4, 500);

    const pages = paginate([...lines(8), rule], 130);

    expect(pages.map(({ ids }) => ids.includes('a3'))).toEqual([false, true, false, false]);
    expect(pages.every(({ cutIds }) => cutIds.join() === 'rule')).toBe(true);
  });

  it('adds pages for a long line that goes on below the writing', () => {
    const pages = paginate([...line(0), stroke('rule', 100, 0, 4, 500)], 200);

    expect(pages).toHaveLength(3);
    expect(pages[2]?.ids).toEqual(['rule']);
  });
});
