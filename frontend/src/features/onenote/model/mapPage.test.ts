import { describe, expect, it } from 'vitest';
import { rectBottom, sceneElements, type CanvasElement, type Size } from '@/features/canvas';
import { parsedImage, parsedPage, parsedParagraph, parsedStroke } from '../testFixtures';
import { mapPage } from './mapPage';
import type { StoredPicture } from './mapPicture';
import type { OutlineBlock, ParsedPage } from './parsedSection';
import { HALF_INCH, HIMETRIC } from './oneNoteHelpers';

const MARGIN = 48;
const PICTURE: StoredPicture = { assetId: 'stored', size: { width: 800, height: 600 } };
const BLOCK_HEIGHT = 300;

async function elementsOf(page: Partial<ParsedPage>): Promise<CanvasElement[]> {
  const measure = async (_: string, width: number): Promise<Size> => ({
    width,
    height: BLOCK_HEIGHT,
  });
  const { scene } = await mapPage(parsedPage(page), new Map([[0, PICTURE]]), measure);
  return sceneElements(scene);
}

function outline(...blocks: OutlineBlock[]): Partial<ParsedPage> {
  return { outlines: [{ offset_x: 1, offset_y: 6, max_width: 8, blocks }] };
}

describe('mapPage', () => {
  it('maps pen ink with its pressure to the corner of the paper', async () => {
    const [stroke] = await elementsOf({
      strokes: [parsedStroke({ offset_x: -10, offset_y: -20 })],
    });
    expect(stroke).toMatchObject({
      type: 'stroke',
      tool: 'pen',
      color: 'ink.default',
      simulatePressure: false,
      x: MARGIN,
      y: MARGIN,
    });
    if (stroke?.type !== 'stroke') throw new Error('Expected a stroke.');
    const [x1 = 0, y1 = 0, pressure1, x2 = 0, y2 = 0, pressure2] = stroke.points;
    expect([pressure1, pressure2]).toEqual([0.4, 0.8]);
    expect(x2 - x1).toBeCloseTo(254 * HIMETRIC, 1);
    expect(y2 - y1).toBeCloseTo(127 * HIMETRIC, 1);
  });

  it('simulates pressure that is missing or meant to be ignored', async () => {
    const strokes = await elementsOf({
      strokes: [
        parsedStroke({ ignore_pressure: true }),
        parsedStroke({ has_pressure: false, points: [0, 0, -1] }),
      ],
    });
    expect(strokes).toMatchObject([{ simulatePressure: true }, { simulatePressure: true }]);
    expect(strokes[1]).toHaveProperty('points.2', 0.5);
  });

  it('puts pictures below text, and highlighters below pens', async () => {
    const highlighter = parsedStroke({ color: 0x0020f3fa, width: 400, raster_operation: 9 });
    const elements = await elementsOf({
      ...outline(parsedParagraph('Text'), { kind: 'image', image: parsedImage() }),
      strokes: [parsedStroke(), highlighter],
      images: [parsedImage(), parsedImage({ is_background: true, width: 20 })],
    });
    expect(elements).toMatchObject([
      { type: 'image', width: 20 * HALF_INCH },
      { type: 'image' },
      { type: 'image' },
      { type: 'text' },
      { type: 'stroke', tool: 'highlighter', color: 'ink.highlight-yellow' },
      { type: 'stroke', tool: 'pen' },
    ]);
  });

  it.each([
    ['both sides', { width: 6, height: 2 }, { width: 6 * HALF_INCH, height: 2 * HALF_INCH }],
    ['only its width', { width: 8 }, { width: 8 * HALF_INCH, height: 6 * HALF_INCH }],
    ['only its height', { height: 6 }, { width: 8 * HALF_INCH, height: 6 * HALF_INCH }],
    ['no size', {}, PICTURE.size],
  ])('gives a picture its size if OneNote tells %s', async (_, given, expected) => {
    const [picture] = await elementsOf({ images: [parsedImage(given)] });
    expect(picture?.width).toBeCloseTo(expected.width, 1);
    expect(picture?.height).toBeCloseTo(expected.height, 1);
  });

  it('leaves out pictures that could not be stored', async () => {
    expect(await elementsOf({ images: [parsedImage({ image_index: 7 })] })).toEqual([]);
  });

  it('keeps plain text plain, and turns formatted text and tables into Markdown', async () => {
    const elements = await elementsOf(
      outline(
        parsedParagraph('Plain', { font_size_pt: 12 }),
        parsedParagraph('text'),
        { kind: 'table', rows: [['Name'], ['Alpha']], col_widths: [3, 4] },
        parsedParagraph('', { runs: [{ text: 'Bold', bold: true }] }),
      ),
    );
    expect(elements).toMatchObject([
      { type: 'text', text: 'Plain\ntext', color: 'ink.default' },
      { type: 'block', data: { markdown: '| Name |\n| --- |\n| Alpha |' }, width: 7 * HALF_INCH },
      { type: 'block', data: { markdown: '**Bold**' } },
    ]);
  });

  it('places the parts of an outline below each other, however high they turn out', async () => {
    const elements = await elementsOf(
      outline(
        { kind: 'table', rows: [['A long cell']], col_widths: [] },
        { kind: 'ink', strokes: [parsedStroke({ embedded: true })] },
        parsedParagraph('After it'),
      ),
    );
    const [table, text, ink] = elements;
    if (!table || !ink || !text) throw new Error('A part is missing.');
    expect(table.height).toBe(BLOCK_HEIGHT);
    expect(ink.y).toBeGreaterThan(rectBottom(table));
    expect(text.y).toBeGreaterThan(rectBottom(ink));
  });
});
