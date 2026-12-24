import { describe, expect, it } from 'vitest';
import type { CanvasElement, PdfPageElement, StrokeElement } from '@/features/canvas';
import { applyMatrix, invertMatrix, worldToPage, type Matrix } from './matrix';
import {
  assignToPages,
  layoutDraft,
  MARGIN,
  PAGE_HEIGHT,
  PAGE_WIDTH,
  pageScale,
} from './pageLayout';
import { MAX_PIXELS, MAX_SIDE, planPictures } from './planPictures';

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

/** Lines of letters of a size, from left to right over `width`. */
function writing(letter: number, width: number, lineCount: number): StrokeElement[] {
  return Array.from({ length: lineCount }, (_, line) => [
    stroke(`l${line}`, 0, line * letter * 2, letter, letter),
    stroke(`r${line}`, width - letter, line * letter * 2, letter, letter),
  ]).flat();
}

describe('layoutDraft', () => {
  const printable = PAGE_WIDTH - 2 * MARGIN;

  it('fits wide content between the margins', () => {
    const layout = layoutDraft(writing(150, 9000, 3));

    expect(layout?.scale).toBeCloseTo(printable / 9008);
  });

  it('does not enlarge small notes beyond a comfortable writing size', () => {
    const layout = layoutDraft(writing(8, 100, 3));

    // A capital of 8 units, without the 2 of the pen, becomes 14 points high.
    expect(layout?.scale).toBeCloseTo(14 / 6);
  });

  it('has nothing to lay out for an empty draft', () => {
    expect(layoutDraft([])).toBeNull();
  });

  it('shrinks the page of something that is a little taller than a page', () => {
    const tall = stroke('frame', 0, 0, 100, 100);
    const picture: CanvasElement = { ...tall, type: 'image', height: 190, assetId: 'a' };
    const layout = layoutDraft([picture]);
    const page = layout?.pages[0];

    expect(layout && page && pageScale(layout, page)).toBeLessThanOrEqual(
      (PAGE_HEIGHT - 2 * MARGIN) / 190,
    );
  });
});

describe('assignToPages', () => {
  const page = (pageNumber: number, y: number): PdfPageElement => ({
    id: `page${pageNumber}`,
    type: 'pdf-page',
    author: 'user',
    createdAt: 0,
    x: 0,
    y,
    width: 800,
    height: 1000,
    assetId: 'pdf',
    pageNumber,
  });

  it('gives each note to the page that its middle is on, and collects the rest', () => {
    const notes = [
      stroke('on2', 100, 1100, 50, 20),
      stroke('straddling', 780, 100, 30, 20),
      stroke('beside', 900, 100, 50, 20),
    ];

    const { pages, beside } = assignToPages([page(2, 1032), page(1, 0), ...notes]);

    expect(pages.map(({ page, notes }) => [page.id, notes.map(({ id }) => id)])).toEqual([
      ['page1', ['straddling']],
      ['page2', ['on2']],
    ]);
    expect(beside.map(({ id }) => id)).toEqual(['beside']);
  });
});

describe('matrices', () => {
  it('maps the world onto a page, downwards becoming upwards', () => {
    const matrix = worldToPage({ x: 10, y: 20 }, 0.5, 48, 794);

    expect(applyMatrix(matrix, { x: 10, y: 20 })).toEqual({ x: 48, y: 794 });
    expect(applyMatrix(matrix, { x: 110, y: 120 })).toEqual({ x: 98, y: 744 });
  });

  it('inverts the transform of a rotated page', () => {
    // Rotated by 90 degrees and scaled, as pdf.js reports it for /Rotate 90.
    const view: Matrix = [0, 1.5, 1.5, 0, -30, -15];
    const point = { x: 200, y: 300 };

    const back = applyMatrix(view, applyMatrix(invertMatrix(view), point));

    expect(back.x).toBeCloseTo(point.x);
    expect(back.y).toBeCloseTo(point.y);
  });
});

describe('planPictures', () => {
  const pixels = ({ area, scale }: ReturnType<typeof planPictures>[number]) => ({
    width: area.width * scale,
    height: area.height * scale,
  });

  it('draws a small note large enough to read', () => {
    const [plan, ...more] = planPictures(writing(22, 500, 3));

    expect(more).toEqual([]);
    expect(plan?.scale).toBeCloseTo(2);
  });

  it('splits a long draft between lines, within what browsers can draw', () => {
    const elements = writing(20, 800, 600);

    const plans = planPictures(elements);

    expect(plans.length).toBeGreaterThan(1);
    for (const plan of plans) {
      const { width, height } = pixels(plan);
      expect(width * height).toBeLessThanOrEqual(MAX_PIXELS * 1.001);
      expect(Math.max(width, height)).toBeLessThanOrEqual(MAX_SIDE * 1.001);
      // Letters of 18 units without the pen stay easy to read.
      expect(plan.scale * 18).toBeGreaterThanOrEqual(16);
    }
    expect(plans.flatMap(({ ids }) => ids)).toHaveLength(elements.length);
  });

  it('keeps one picture for the clipboard, however small it gets', () => {
    expect(planPictures(writing(20, 800, 600), { split: false })).toHaveLength(1);
  });
});
