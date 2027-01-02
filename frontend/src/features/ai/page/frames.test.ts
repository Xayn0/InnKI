import { describe, expect, it } from 'vitest';
import { rectUnion, type Point, type Rect, type StrokeElement } from '@/features/canvas';
import { typedResult } from '../testing/fixtures';
import { drawLooseFrame, WrittenPage } from '../testing/WrittenPage';
import { findFrames } from './frames';
import { readPage } from './readPage';

const LETTER = 30;

function strokesOf(page: WrittenPage): StrokeElement[] {
  return Object.values(page.scene().elements) as StrokeElement[];
}

function framesOf(page: WrittenPage): string[][] {
  return findFrames(strokesOf(page), LETTER).map(({ elementIds }) => elementIds.toSorted());
}

function idsOf(strokes: readonly StrokeElement[]): string[] {
  return strokes.map(({ id }) => id).toSorted();
}

function drawBox(page: WrittenPage, { x, y }: Point, width: number, height: number) {
  return [
    page.draw({ x, y }, { x: x + width, y: y + 3 }),
    page.draw({ x: x + width, y: y - 6 }, { x: x + width + 4, y: y + height }),
    page.draw({ x: x + width, y: y + height }, { x: x - 8, y: y + height }),
    page.draw({ x, y: y + height }, { x: x + 2, y: y + 8 }),
  ];
}

describe('findFrames', () => {
  it.each([20, 95, 300])('finds a loose, slanted box, with letters %s high', async (letter) => {
    const page = new WrittenPage();
    await page.write(['$S = 4(k+1)$', '$b^2 = 3k^2$'], { x: -24 * letter, y: 2 * letter }, letter);
    const sides = drawLooseFrame(page, { x: 0, y: 0 }, letter);

    const [frame, ...others] = findFrames(strokesOf(page), letter);

    expect(frame?.elementIds.toSorted()).toEqual(idsOf(sides));
    expect(others).toEqual([]);
  });

  it('finds a box whose sides go past the corners', () => {
    const page = new WrittenPage();
    const sides = [
      page.draw({ x: -90, y: 0 }, { x: 700, y: 3 }),
      page.draw({ x: 600, y: -80 }, { x: 604, y: 400 }),
      page.draw({ x: 690, y: 320 }, { x: -80, y: 324 }),
      page.draw({ x: 0, y: 400 }, { x: 2, y: -70 }),
    ];
    expect(framesOf(page)).toEqual([idsOf(sides)]);
  });

  it('finds boxes that stand side by side, and circles', () => {
    const page = new WrittenPage();
    const left = drawBox(page, { x: 0, y: 0 }, 400, 300);
    const right = drawBox(page, { x: 460, y: 5 }, 400, 290);
    const circle = page.trace(
      Array.from({ length: 40 }, (_, index) => {
        const angle = (index / 40) * 2 * Math.PI;
        return { x: 1200 + Math.cos(angle) * 200, y: 150 + Math.sin(angle) * 160 };
      }),
    );

    expect(framesOf(page).toSorted()).toEqual(
      [idsOf(left), idsOf(right), idsOf([circle])].toSorted(),
    );
  });

  it('is not confused by the writing in a box', async () => {
    const page = new WrittenPage();
    const box = drawBox(page, { x: 0, y: 0 }, 900, 420);
    await page.write(['$3 | a^2 => 3 | a$', '$b^2 = 3k^2$', 'contradiction'], { x: 60, y: 50 }, 40);
    page.draw({ x: 60, y: 330 }, { x: 500, y: 334 });

    expect(framesOf(page)).toEqual([idsOf(box)]);
  });

  it.each<[string, (page: WrittenPage) => void]>([
    [
      'two lines across the page',
      (page) => {
        page.draw({ x: 0, y: 100 }, { x: 900, y: 104 });
        page.draw({ x: 0, y: 200 }, { x: 900, y: 204 });
      },
    ],
    [
      'the brackets of a tall matrix',
      (page) => {
        for (const [x, hook] of [
          [100, 30],
          [300, -30],
        ] as const) {
          page.trace([
            { x: x + hook, y: 0 },
            { x, y: 0 },
            { x, y: 400 },
            { x: x + hook, y: 400 },
          ]);
        }
      },
    ],
    [
      'three sides of a box',
      (page) => {
        page.draw({ x: 0, y: 0 }, { x: 600, y: 0 });
        page.draw({ x: 600, y: 0 }, { x: 600, y: 300 });
        page.draw({ x: 0, y: 0 }, { x: 0, y: 300 });
      },
    ],
    [
      'a square with a diagonal',
      (page) => {
        drawBox(page, { x: 0, y: 0 }, 400, 400);
        page.draw({ x: 0, y: 0 }, { x: 400, y: 400 });
      },
    ],
    [
      'a table',
      (page) => {
        drawBox(page, { x: 0, y: 0 }, 900, 400);
        page.draw({ x: 0, y: 90 }, { x: 900, y: 92 });
        page.draw({ x: 300, y: 0 }, { x: 301, y: 400 });
      },
    ],
  ])('is not fooled by %s', (_, draw) => {
    const page = new WrittenPage();
    draw(page);
    expect(framesOf(page)).toEqual([]);
  });

  it('leaves the edges of a drawn graph together with its nodes', async () => {
    const page = new WrittenPage();
    const corners = [
      { x: 0, y: 0 },
      { x: 500, y: 0 },
      { x: 500, y: 400 },
      { x: 0, y: 400 },
    ];
    for (const [index, { x, y }] of corners.entries()) {
      await page.write(['a', 'b', 'c', 'd'].slice(index, index + 1), { x: x - 10, y: y - 15 }, 30);
      const next = corners[(index + 1) % 4] ?? corners[0]!;
      const step = { x: Math.sign(next.x - x) * 40, y: Math.sign(next.y - y) * 40 };
      page.draw({ x: x + step.x, y: y + step.y }, { x: next.x - step.x, y: next.y - step.y });
    }
    expect(framesOf(page)).toEqual([]);
  });

  it('is quick on a page full of joined writing', () => {
    const page = new WrittenPage();
    for (let index = 0; index < 1500; index += 1) {
      const at = { x: (index % 10) * 160, y: Math.floor(index / 10) * 55 };
      page.draw(at, { x: at.x + 130, y: at.y + 12 }, 10);
    }
    const start = performance.now();
    expect(framesOf(page)).toEqual([]);
    expect(performance.now() - start).toBeLessThan(1500);
  });
});

describe('a page with a frame', () => {
  it('has one region for all of its strokes, and says whether something is in it', async () => {
    const page = new WrittenPage();
    await page.write(['$S = 4(k+1)$', '$4 | S$'], { x: -1200, y: 100 }, LETTER);
    const sides = drawLooseFrame(page, { x: 0, y: 0 }, LETTER);

    page.draw({ x: 200, y: 150 }, { x: 201, y: 151 });

    const { regions, sections } = readPage(page.scene());

    const [frame, ...others] = regions;
    expect(frame).toMatchObject({ id: 'frame-1', kind: 'frame' });
    expect(frame?.elementIds.toSorted()).toEqual(idsOf(sides));
    expect(frame?.content).toContain('still empty');

    expect(others.some(({ content }) => content)).toBe(false);
    expect(sections.filter((section) => section.regions.includes(frame!))).toHaveLength(1);
  });

  it('keeps what is in a frame apart from it, in the same section', async () => {
    const page = new WrittenPage();
    drawBox(page, { x: 0, y: 0 }, 900, 420);
    const text = await page.write(['a = 2k', 'b = 3k'], { x: 60, y: 60 }, 40);

    const { regions, sections } = readPage(page.scene());

    const [frame, ...writing] = regions;
    expect(frame?.content).toContain('around what is in it');
    expect(writing.flatMap(({ elementIds }) => elementIds).toSorted()).toEqual(idsOf(text));
    expect(sections).toHaveLength(1);
  });

  it('counts a small box around a word as a part of the word', async () => {
    const page = new WrittenPage();
    const word = await page.write(['x = 3'], { x: 20, y: 15 }, LETTER);
    const box = page.trace([
      { x: 0, y: 0 },
      { x: 150, y: 0 },
      { x: 150, y: 80 },
      { x: 0, y: 80 },
      { x: 0, y: 2 },
    ]);

    const { regions } = readPage(page.scene());

    expect(regions).toHaveLength(1);
    expect(regions[0]?.elementIds.toSorted()).toEqual(idsOf([...word, box]));
  });

  it('keeps a drawn 320x190 rectangle separate from scaled writing inside it', async () => {
    const page = new WrittenPage();
    const box = drawBox(page, { x: 100, y: 100 }, 320, 190);
    const equation = await page.write(['y = 2x + 1'], { x: 120, y: 170 }, 40);

    const { regions } = readPage(page.scene());
    const frame = regions.find((region) => region.id === 'frame-1');
    const inner = regions.filter((region) => region.id !== 'frame-1');

    expect(frame?.elementIds.toSorted()).toEqual(idsOf(box));
    expect(frame?.content).toContain('around what is in it');
    expect(inner.flatMap(({ elementIds }) => elementIds).toSorted()).toEqual(idsOf(equation));
  });

  it('is not empty while a result in it waits for the user', async () => {
    const page = new WrittenPage();
    await page.write(['a = 2k'], { x: -600, y: 60 }, 40);
    drawBox(page, { x: 0, y: 0 }, 900, 420);
    const contentWith = (...waiting: Rect[]) =>
      readPage(page.scene(), [], Infinity, waiting).regions[0]?.content;

    expect(contentWith({ x: 200, y: 100, width: 300, height: 200 })).toContain('what is in it');
    expect(contentWith({ x: 1200, y: 100, width: 300, height: 200 })).toContain('still empty');
  });

  it('is not empty once a result is in it', async () => {
    const page = new WrittenPage();
    await page.write(['a = 2k'], { x: -600, y: 60 }, 40);
    const sides = drawBox(page, { x: 0, y: 0 }, 900, 420);
    const scene = page.scene();
    const { elements } = typedResult('answer', { x: 200, y: 100, width: 300, height: 200 });
    const [answer] = elements;
    const filled = {
      ...scene,
      order: [...scene.order, answer!.id],
      elements: { ...scene.elements, [answer!.id]: answer! },
    };

    const [frame] = readPage(filled).regions;

    expect(frame?.bounds).toEqual(rectUnion(sides));
    expect(frame?.content).toContain('around what is in it');
  });
});
