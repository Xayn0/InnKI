import { describe, expect, it } from 'vitest';
import {
  HALF_INCH_TO_PX,
  HIMETRIC_TO_PX,
  mapPageToScene,
  PAGE_MARGIN,
  tableToMarkdown,
  type ResolvedImageAsset,
} from './mapPage';
import type { ParsedPage, ParsedStroke } from './types';

function makeStroke(overrides: Partial<ParsedStroke> = {}): ParsedStroke {
  return {
    points: [0, 0, 0.4, 254, 127, 0.8],
    has_pressure: true,
    ignore_pressure: false,
    width: 70,
    height: 70,
    color: 0x00101010, // near-black
    transparency: null,
    pen_tip: null,
    raster_operation: 0,
    offset_x: 0,
    offset_y: 0,
    scaling_x: null,
    scaling_y: null,
    embedded: false,
    ...overrides,
  };
}

function emptyPage(overrides: Partial<ParsedPage> = {}): ParsedPage {
  return {
    title: 'Lecture 1',
    level: 0,
    strokes: [],
    outlines: [],
    images: [],
    skipped: { audio: 0, video: 0, attachments: 0, images: 0, other: 0 },
    truncated_strokes: false,
    ...overrides,
  };
}

describe('mapPageToScene', () => {
  it('maps pen ink with pressure, near-black default color, and no negative coordinates', () => {
    let seq = 0;
    const page = emptyPage({
      strokes: [
        makeStroke({
          offset_x: -10,
          offset_y: -20,
        }),
      ],
    });

    const { scene, truncatedElements } = mapPageToScene(page, new Map(), {
      scale: 1,
      makeId: () => `el-${++seq}`,
      now: 1000,
    });

    expect(truncatedElements).toBe(false);
    expect(scene.order).toEqual(['el-1']);
    const el = scene.elements['el-1'];
    expect(el?.type).toBe('stroke');
    if (el?.type !== 'stroke') return;
    expect(el.tool).toBe('pen');
    expect(el.color).toBe('ink.default');
    expect(el.simulatePressure).toBe(false);
    // Shifted cleanly onto InnKI's fixed (0, 0) paper corner with PAGE_MARGIN.
    expect(el.x).toBe(PAGE_MARGIN);
    expect(el.y).toBe(PAGE_MARGIN);
    // Pressure values preserved in flat [x, y, p] array.
    expect(el.points[2]).toBeCloseTo(0.4, 2);
    expect(el.points[5]).toBeCloseTo(0.8, 2);
    // Geometry delta matches HIMETRIC_TO_PX.
    expect(el.points[3]! - el.points[0]!).toBeCloseTo(254 * HIMETRIC_TO_PX, 1);
    expect(el.points[4]! - el.points[1]!).toBeCloseTo(127 * HIMETRIC_TO_PX, 1);
  });

  it('sets simulatePressure when ignore_pressure is true or pressure is missing', () => {
    let seq = 0;
    const page = emptyPage({
      strokes: [
        makeStroke({ ignore_pressure: true }),
        makeStroke({ has_pressure: false, points: [0, 0, -1, 100, 0, -1] }),
      ],
    });
    const { scene } = mapPageToScene(page, new Map(), { scale: 1, makeId: () => `s-${++seq}` });
    const s1 = scene.elements['s-1'];
    const s2 = scene.elements['s-2'];
    expect(s1?.type === 'stroke' && s1.simulatePressure).toBe(true);
    expect(s2?.type === 'stroke' && s2.simulatePressure).toBe(true);
    if (s2?.type === 'stroke') {
      expect(s2.points[2]).toBe(0.5);
    }
  });

  it('maps highlighter strokes under pen strokes with translucent color', () => {
    let seq = 0;
    const page = emptyPage({
      strokes: [
        makeStroke({ color: 0x00101010 }),
        makeStroke({
          width: 400,
          height: 56,
          color: 0x0020f3fa, // bright yellow
          transparency: 127,
          pen_tip: 1,
          raster_operation: 9,
        }),
      ],
    });
    const { scene } = mapPageToScene(page, new Map(), { scale: 1, makeId: () => `h-${++seq}` });
    const first = scene.elements[scene.order[0]!];
    const second = scene.elements[scene.order[1]!];
    expect(first?.type === 'stroke' && first.tool).toBe('highlighter');
    expect(first?.type === 'stroke' && first.color).toBe('ink.highlight-yellow');
    expect(first?.type === 'stroke' && first.size).toBeGreaterThanOrEqual(14);
    expect(second?.type === 'stroke' && second.tool).toBe('pen');
  });

  it('maps plain text to TextElement, formatted outlines and tables to Markdown BlockElements, and images via AssetStore', () => {
    let seq = 0;
    const assets = new Map<number, ResolvedImageAsset>([
      [0, { assetId: 'asset-img-0', naturalSize: { width: 800, height: 600 } }],
    ]);
    const page = emptyPage({
      images: [
        {
          image_index: 0,
          extension: 'png',
          offset_x: 1,
          offset_y: 1,
          width: 6,
          height: 4,
          is_background: false,
          alt_text: 'Diagram',
        },
      ],
      outlines: [
        {
          offset_x: 1,
          offset_y: 6,
          max_width: 8,
          blocks: [
            {
              kind: 'paragraph',
              indent: 0,
              list_marker: null,
              heading_level: null,
              font_size_pt: 12,
              runs: [{ text: 'Plain note line' }],
            },
            {
              kind: 'table',
              rows: [
                ['Name', 'Value | Unit'],
                ['Alpha', '42'],
              ],
              col_widths: [3, 4],
            },
          ],
        },
      ],
    });

    const { scene } = mapPageToScene(page, assets, { scale: 1, makeId: () => `e-${++seq}` });
    const elements = scene.order.map((id) => scene.elements[id]!);
    const img = elements.find((e) => e.type === 'image');
    const txt = elements.find((e) => e.type === 'text');
    const blk = elements.find((e) => e.type === 'block');

    expect(img).toMatchObject({
      type: 'image',
      assetId: 'asset-img-0',
      width: 6 * HALF_INCH_TO_PX,
      height: 4 * HALF_INCH_TO_PX,
    });
    expect(txt).toMatchObject({ type: 'text', text: 'Plain note line', color: 'ink.default' });
    expect(blk?.type).toBe('block');
    if (blk?.type === 'block' && blk.data.kind === 'markdown') {
      expect(blk.data.markdown).toContain('| Name | Value \\| Unit |');
      expect(blk.data.markdown).toContain('| Alpha | 42 |');
    }
    // Every element is placed strictly on non-negative paper coordinates.
    for (const el of elements) {
      expect(el.x).toBeGreaterThanOrEqual(PAGE_MARGIN);
      expect(el.y).toBeGreaterThanOrEqual(PAGE_MARGIN);
    }
  });

  it('escapes pipes and newlines in Markdown tables', () => {
    expect(
      tableToMarkdown([
        ['Col A', 'Col | B'],
        ['Line 1\nLine 2', 'ok'],
      ]),
    ).toBe('| Col A | Col \\| B |\n| --- | --- |\n| Line 1 Line 2 | ok |');
  });
});
