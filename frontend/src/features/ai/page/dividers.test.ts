import { describe, expect, it } from 'vitest';
import type { Point, StrokeElement } from '@/features/canvas';
import { WrittenPage } from '../testing/WrittenPage';
import { findDividers } from './dividers';

const LETTER = 30;

function dividersOf(page: WrittenPage) {
  return findDividers(Object.values(page.scene().elements) as StrokeElement[], LETTER);
}

async function pageWith(...blocks: Array<[lines: string[], at: Point]>): Promise<WrittenPage> {
  const page = new WrittenPage();
  for (const [lines, at] of blocks) await page.write(lines, at, LETTER);
  return page;
}

describe('findDividers', () => {
  it('finds lines across the page and down, also crooked and tilted ones', async () => {
    const page = await pageWith([['Matrices', '$A = B$'], { x: 60, y: 60 }]);
    const across = page.draw({ x: 20, y: 300 }, { x: 1100, y: 360 }, 12);
    const down = page.draw({ x: 600, y: 10 }, { x: 580, y: 900 }, 10);
    expect(dividersOf(page).map(({ direction, elementIds }) => [direction, elementIds])).toEqual([
      ['across', [across.id]],
      ['down', [down.id]],
    ]);
  });

  it('takes an interrupted or a dashed line as one', async () => {
    const page = await pageWith([['above'], { x: 60, y: 60 }]);
    const dashes = Array.from({ length: 9 }, (_, index) =>
      page.draw({ x: 40 + index * 90, y: 300 + index }, { x: 100 + index * 90, y: 301 + index }),
    );
    const [divider, ...others] = dividersOf(page);
    expect(divider?.elementIds).toEqual(dashes.map(({ id }) => id));
    expect(others).toEqual([]);
  });

  it('may touch the tail of a letter', async () => {
    const page = await pageWith([['gypsy yard'], { x: 60, y: 60 }]);
    page.draw({ x: 20, y: 100 }, { x: 1300, y: 104 }, 3);
    expect(dividersOf(page)).toHaveLength(1);
  });

  it.each<[string, (page: WrittenPage) => void]>([
    ['an underline', (page) => page.draw({ x: 60, y: 100 }, { x: 380, y: 102 })],
    ['a crossed out line', (page) => page.draw({ x: 40, y: 75 }, { x: 560, y: 78 })],
    [
      'a frame',
      (page) => {
        page.draw({ x: 600, y: 60 }, { x: 1300, y: 62 });
        page.draw({ x: 600, y: 460 }, { x: 1300, y: 462 });
        page.draw({ x: 600, y: 60 }, { x: 602, y: 460 });
        page.draw({ x: 1300, y: 60 }, { x: 1302, y: 460 });
      },
    ],
    [
      'the axes of a plot',
      (page) => {
        page.draw({ x: 600, y: 300 }, { x: 1100, y: 302 });
        page.draw({ x: 850, y: 100 }, { x: 852, y: 500 });
      },
    ],
    ['a curve', (page) => page.draw({ x: 600, y: 300 }, { x: 1300, y: 302 }, 60)],
  ])('is not fooled by %s', async (_, draw) => {
    const page = await pageWith([['Some words'], { x: 60, y: 60 }]);
    draw(page);
    expect(dividersOf(page)).toEqual([]);
  });

  it('leaves out the bar of a long fraction and the lines of the AI', async () => {
    const page = await pageWith(
      [['a + b + c + d + e'], { x: 60, y: 60 }],
      [['1 + 2 + 3 + 4 + 5'], { x: 60, y: 115 }],
    );
    page.draw({ x: 50, y: 103 }, { x: 420, y: 104 });
    expect(dividersOf(page)).toEqual([]);

    const line = new WrittenPage().draw({ x: 0, y: 500 }, { x: 1200, y: 500 });
    expect(findDividers([line], LETTER)).toHaveLength(1);
    expect(findDividers([{ ...line, author: 'ai' }], LETTER)).toEqual([]);
    expect(findDividers([{ ...line, groupId: 'result' }], LETTER)).toEqual([]);
  });

  it('recognizes clean snapped straight lines as dividers, and ignores a single-stroke box', async () => {
    const page = await pageWith([['Notes above'], { x: 60, y: 60 }]);
    const cleanLine = page.draw({ x: 20, y: 260 }, { x: 1100, y: 260 }, 0);
    // Clean single-stroke closed rectangle (as draw-and-hold creates): first sample equals last.
    const boxPoints = [
      ...Array.from({ length: 13 }, (_, i) => [600 + i * 25, 320, 0.5]),
      ...Array.from({ length: 13 }, (_, i) => [900, 320 + i * 15, 0.5]),
      ...Array.from({ length: 13 }, (_, i) => [900 - i * 25, 500, 0.5]),
      ...Array.from({ length: 13 }, (_, i) => [600, 500 - i * 15, 0.5]),
    ].flat();
    const cleanBox: StrokeElement = {
      id: 'clean-box',
      type: 'stroke',
      author: 'user',
      createdAt: 0,
      tool: 'pen',
      color: 'ink.default',
      size: 2.5,
      simulatePressure: false,
      x: 598.75,
      y: 318.75,
      width: 302.5,
      height: 182.5,
      points: boxPoints.map((v, idx) =>
        idx % 3 === 0 ? v - 598.75 : idx % 3 === 1 ? v - 318.75 : v,
      ),
    };
    const found = findDividers(
      [...(Object.values(page.scene().elements) as StrokeElement[]), cleanBox],
      LETTER,
    );
    expect(found.map(({ direction, elementIds }) => [direction, elementIds])).toEqual([
      ['across', [cleanLine.id]],
    ]);
  });
});
