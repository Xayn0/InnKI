import { describe, expect, it } from 'vitest';
import { rectArea, rectContainsRect, rectsIntersect, type CanvasElement } from '@/features/canvas';
import { readPage } from '../page/readPage';
import { LIMITS, type CanvasContext } from '../protocol';
import { page, rect, sceneOf, stroke } from '../testing/fixtures';
import { IMAGE_SIDE, legibleSide, planImages } from './planImages';

const viewport = rect(0, 0, 390, 700);

const SIDE = 1500;

function writing(...lines: Array<{ x?: number; y: number }>): CanvasElement[] {
  return lines.flatMap(({ x = 40, y }, line) =>
    Array.from({ length: 10 }, (_, letter) =>
      stroke(`${line}-${letter}`, rect(x + letter * 28, y, 22, 30)),
    ),
  );
}

const everyLine = (count: number, distance: number) =>
  Array.from({ length: count }, (_, index) => ({ y: 100 + index * distance }));

function plan(
  elements: CanvasElement[],
  {
    selection = [] as string[],
    screen = viewport,
    scope = 'document' as CanvasContext['scope'],
  } = {},
) {
  const { regions } = readPage(sceneOf(...elements), selection, SIDE);
  return { regions, ...planImages(regions, screen, SIDE, scope) };
}

function cutOff({ regions, images }: ReturnType<typeof plan>) {
  return regions.filter(({ bounds }) => !images.some((image) => rectContainsRect(image, bounds)));
}

describe('the first image', () => {
  it('shows what is on screen, without the empty paper', () => {
    const { focus, images } = plan(writing({ y: 300 }));
    expect(focus).toBe('viewport');
    expect(images).toHaveLength(1);
    expect(images[0]?.height).toBeLessThan(400);
    expect(rectContainsRect(viewport, images[0]!)).toBe(true);
  });

  it('shows a selection with its surroundings', () => {
    const { focus, images, regions, imageOf } = plan(writing({ y: 300 }, { y: 2500 }), {
      selection: ['1-3'],
    });
    expect(focus).toBe('selection');
    expect(rectContainsRect(images[0]!, rect(0, 2350, 250, 330))).toBe(true);
    expect(regions.filter(({ selected }) => selected).map((r) => imageOf.get(r))).toEqual([0]);
  });

  it('completes a line that the edge of the screen cuts off', () => {
    const [line] = plan(writing({ x: 200, y: 300 })).images;
    expect(rectContainsRect(line!, rect(200, 300, 274, 30))).toBe(true);
  });

  it('shows the nearest work when the screen is empty', () => {
    const { images } = plan(writing({ y: 3000 }, { y: 9000 }));
    expect(rectContainsRect(images[0]!, rect(40, 3000, 274, 30))).toBe(true);
  });

  it('shows the screen when there is nothing at all', () => {
    expect(plan([])).toMatchObject({ images: [viewport], isComplete: true });
  });

  it('stays legible when the user has zoomed out', () => {
    const zoomedOut = plan(writing(...everyLine(120, 60)), { screen: rect(-500, 0, 3900, 7000) });
    for (const { width, height } of zoomedOut.images) {
      expect(Math.max(width, height)).toBeLessThan(SIDE * 1.1);
    }
    expect(cutOff(zoomedOut)).toEqual([]);
    expect(zoomedOut.isComplete).toBe(true);
  });
});

describe('the other images', () => {
  it('show everything that is not on screen, and no line is cut', () => {
    const long = plan(writing(...everyLine(80, 90)), { screen: rect(0, 3000, 390, 700) });
    expect(long.images.length).toBeGreaterThan(3);
    expect(cutOff(long)).toEqual([]);
    expect(long.isComplete).toBe(true);
    expect(long.imageOf.size).toBe(long.regions.length);
  });

  it('are in reading order', () => {
    const { images } = plan(
      writing({ x: 40, y: 200 }, { x: 5000, y: 4000 }, { x: 40, y: 4000 }, { x: 40, y: 2000 }),
    );
    expect(images.slice(1).map(({ x, y }) => [x > 1000, y > 3000])).toEqual([
      [false, false],
      [false, true],
      [true, true],
    ]);
  });

  it('do not photograph the empty paper between notes', () => {
    const { images } = plan(writing({ y: 200 }, { y: 2000 }, { x: 3000, y: 200 }));
    expect(images).toHaveLength(3);
    for (const image of images.slice(1)) expect(rectArea(image)).toBeLessThan(350 * 100);
  });

  it('share an image rather than leaving some scattered notes out', () => {
    const notes = Array.from({ length: 9 }, (_, index) => ({
      x: 1000 + (index % 3) * 600,
      y: 1000 + Math.floor(index / 3) * 600,
    }));
    const scattered = plan(writing(...notes));
    expect(scattered.images.length).toBeLessThanOrEqual(1 + LIMITS.moreSnapshots);
    expect(scattered.isComplete).toBe(true);
    expect(cutOff(scattered)).toEqual([]);
  });

  it('show the nearest part of a document that is too long, and say that something is missing', () => {
    const screen = rect(0, 30_000, 390, 700);
    const huge = plan(writing(...everyLine(700, 90)), { screen });
    expect(huge.images).toHaveLength(1 + LIMITS.moreSnapshots);
    expect(huge.isComplete).toBe(false);
    for (const { y, height } of huge.images) {
      expect(y).toBeGreaterThan(30_000 - 4 * SIDE);
      expect(y + height).toBeLessThan(30_700 + 4 * SIDE);
      expect(height).toBeGreaterThan(300);
    }
  });

  it('divide a text without gaps between its lines', () => {
    const dense = plan(writing(...everyLine(100, 34)));
    expect(dense.regions.length).toBeGreaterThan(1);
    expect(cutOff(dense)).toEqual([]);
    const strokes = dense.regions.flatMap(({ elementIds }) => elementIds);
    expect(new Set(strokes).size).toBe(1000);
    expect(strokes).toHaveLength(1000);
  });
});

describe('PDF pages', () => {
  const pages = [0, 1, 2].map((index) => page(`p${index}`, rect(0, index * 1100, 800, 1050)));

  it('come one per image, together with what is written on them', () => {
    const note = stroke('note', rect(300, 2500, 100, 30));
    const { regions, images, imageOf } = plan([...pages, note], { screen: rect(0, 0, 800, 1050) });
    const imageById = Object.fromEntries(regions.map((r) => [r.id, imageOf.get(r)]));
    expect(images).toHaveLength(3);
    expect(imageById).toEqual({ p0: 0, p1: 1, p2: 2, 'ink-1': 2 });
  });

  it('belong to the first image when they are partly on screen, and are shown in full after it', () => {
    const { regions, images, imageOf } = plan(pages.slice(0, 1), {
      screen: rect(0, 200, 400, 300),
    });
    expect(images[0]).toEqual(rect(0, 200, 400, 300));
    expect(rectContainsRect(images[1]!, regions[0]!.bounds)).toBe(true);
    expect(imageOf.get(regions[0]!)).toBe(0);
  });
});

it('assigns every region to an image that shows it', () => {
  const { regions, images, imageOf } = plan(
    writing(...everyLine(60, 70), { x: 2000, y: 500 }, { x: 900, y: 4000 }),
  );
  for (const region of regions) {
    expect(rectsIntersect(images[imageOf.get(region)!]!, region.bounds)).toBe(true);
  }
});

describe('legibleSide', () => {
  const pixelsPerLetter = (height: number) => {
    const letters = [1, 2, 3].map((id) => stroke(`${id}`, rect(id * 30, 0, 20, height)));

    return ((height - 2) * IMAGE_SIDE) / legibleSide(sceneOf(...letters));
  };

  it.each([10, 24, 200])('fits as much paper into an image as letters %s high allow', (height) => {
    expect(pixelsPerLetter(height)).toBeCloseTo(20);
  });

  it('splits zoomed-out dense handwriting into tiles that preserve legible letter height', () => {
    const elements = writing(...everyLine(60, 60));
    const scene = sceneOf(...elements);
    const side = legibleSide(scene);
    const screen = rect(-500, 0, 3900, 4000);
    const { regions } = readPage(scene, [], side);
    const { images } = planImages(regions, screen, side, 'visible');
    expect(images.length).toBeGreaterThan(1);
    for (const { width, height } of images) {
      const letterPx = (28 * IMAGE_SIDE) / Math.max(width, height);
      expect(letterPx).toBeGreaterThanOrEqual(17);
    }
  });

  it('keeps print readable, which is smaller than handwriting', () => {
    const scene = sceneOf(page('p', rect(0, 0, 800, 1100)), stroke('s', rect(0, 0, 20, 30)));
    expect(legibleSide(scene)).toBeLessThan(IMAGE_SIDE);
  });

  it('ignores tiny AI strokes when enough user pen strokes exist', () => {
    const userLarge = Array.from({ length: 6 }, (_, i) =>
      stroke(`u-${i}`, rect(i * 80, 0, 40, 120)),
    );
    const aiTiny = Array.from({ length: 20 }, (_, i) => ({
      ...stroke(`a-${i}`, rect(i * 20, 300, 10, 16)),
      author: 'ai' as const,
    }));
    const withAi = legibleSide(sceneOf(...userLarge, ...aiTiny));
    const userOnly = legibleSide(sceneOf(...userLarge));
    expect(withAi).toBeCloseTo(userOnly);
  });
});

describe('visible scope', () => {
  const large = (count: number) =>
    Array.from({ length: count * 12 }, (_, index) =>
      stroke(
        `l${index}`,
        rect(900 + (index % 12) * 160, 500 + Math.floor(index / 12) * 260, 110, 150),
      ),
    );

  it('shows a whole screen of large writing in one image', () => {
    const elements = large(18);
    const screen = rect(300, 200, 9300, 5700);
    const { regions } = readPage(sceneOf(...elements));
    const side = legibleSide(sceneOf(...elements));
    const { images, isComplete } = planImages(regions, screen, side, 'visible');
    expect(images).toHaveLength(1);
    expect(elements.every((element) => rectContainsRect(images[0]!, element))).toBe(true);
    expect(isComplete).toBe(true);
  });

  it('shows the rest of the screen in more images when one would be illegible', () => {
    const screen = rect(-500, 0, 3900, 5000);
    const { images, regions } = plan(writing(...everyLine(120, 60)), { screen, scope: 'visible' });
    expect(images.length).toBeGreaterThan(1);
    const visible = regions.filter(({ bounds }) => rectsIntersect(bounds, screen));
    expect(
      visible.every(({ bounds }) => images.some((image) => rectContainsRect(image, bounds))),
    ).toBe(true);
  });

  it('sends only the main image and marks the plan incomplete when content is off screen', () => {
    const { regions, images, imageOf, isComplete } = plan(writing({ y: 300 }, { y: 2400 }), {
      scope: 'visible',
    });
    expect(images).toHaveLength(1);
    expect(isComplete).toBe(false);
    expect([...imageOf.values()]).toEqual([0]);
    expect(imageOf.has(regions[0]!)).toBe(true);
    expect(imageOf.has(regions[1]!)).toBe(false);
  });

  it('marks the plan complete when all content fits in the main image', () => {
    const { images, isComplete } = plan(writing({ y: 300 }), { scope: 'visible' });
    expect(images).toHaveLength(1);
    expect(isComplete).toBe(true);
  });

  it('excludes a grazing off-screen region from visible scope snapshots and imageOf', () => {
    const main = writing({ x: 80, y: 300 });
    const grazing = [stroke('off-1', rect(-390, 100, 400, 120))];
    const { regions, images, imageOf, isComplete } = plan([...grazing, ...main], {
      scope: 'visible',
    });
    const offRegion = regions.find((r) => r.elementIds.includes('off-1'));
    const mainRegion = regions.find((r) => r.elementIds.includes('0-0'));
    expect(images).toHaveLength(1);
    expect(imageOf.has(mainRegion!)).toBe(true);
    expect(imageOf.has(offRegion!)).toBe(false);
    expect(isComplete).toBe(false);
  });

  it('keeps a large region covering most of the viewport even when it extends off screen', () => {
    const huge = [stroke('huge-1', rect(-200, 100, 1200, 500))];
    const { regions, images, imageOf } = plan(huge, { scope: 'visible' });
    expect(images.length).toBeGreaterThanOrEqual(1);
    expect(imageOf.has(regions[0]!)).toBe(true);
  });

  it('falls back to intersecting regions when only grazing edges touch the viewport', () => {
    const grazing = [stroke('edge-1', rect(-380, 200, 400, 300))];
    const { regions, imageOf } = plan(grazing, { scope: 'visible' });
    expect(imageOf.has(regions[0]!)).toBe(true);
  });
});
