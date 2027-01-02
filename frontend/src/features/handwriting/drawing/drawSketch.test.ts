import { describe, expect, it } from 'vitest';
import { isCanvasElement, rectUnion } from '@/features/canvas';
import type { SketchSpec } from '@/features/canvas/model/types';
import type { HandwritingStyle } from '../index';
import { drawOverlaySketch, drawSketch } from './drawSketch';

const STYLE: HandwritingStyle = {
  color: 'ink.default',
  size: 2.5,
  letterHeight: 22,
};

describe('drawSketch', () => {
  it('renders a 3x3 tic-tac-toe grid with internal bars only and centered cell marks', () => {
    const spec: SketchSpec = {
      width: 300,
      height: 300,
      items: [
        {
          kind: 'grid',
          rows: 3,
          cols: 3,
          cells: [
            { row: 0, col: 0, text: 'X', color: 'blue' },
            { row: 1, col: 1, text: 'O', color: 'red' },
            { row: 9, col: 9, text: 'ignored' },
          ],
        },
      ],
    };

    const result = drawSketch(spec, STYLE, { width: 300, height: 300 });
    expect(result.strokes.length).toBeGreaterThanOrEqual(6);
    expect(result.strokes.every(isCanvasElement)).toBe(true);
    const bounds = rectUnion(result.strokes)!;
    expect(bounds.x).toBeCloseTo(0);
    expect(bounds.y).toBeCloseTo(0);
    expect(bounds.width).toBeCloseTo(result.size.width);
    expect(bounds.height).toBeCloseTo(result.size.height);

    const colors = new Set(result.strokes.map((stroke) => stroke.color));
    expect(colors).toContain('ink.default');
    expect(colors).toContain('ink.blue');
    expect(colors).toContain('ink.red');

    const wideHorizontal = result.strokes.filter((s) => s.width > 200 && s.height < 30);
    const tallVertical = result.strokes.filter((s) => s.height > 200 && s.width < 30);
    expect(wideHorizontal).toHaveLength(2);
    expect(tallVertical).toHaveLength(2);
  });

  it('draws 4 outer border lines when outerBorder is true', () => {
    const spec: SketchSpec = {
      width: 200,
      height: 200,
      items: [{ kind: 'grid', rows: 2, cols: 2, outerBorder: true }],
    };

    const result = drawSketch(spec, STYLE, { width: 200, height: 200 });
    expect(result.strokes).toHaveLength(6);
  });

  it('renders all 7 item kinds with color normalization and crisp mode', () => {
    const spec: SketchSpec = {
      width: 400,
      height: 300,
      items: [
        { kind: 'line', x1: 10, y1: 10, x2: 100, y2: 10, color: 'green' },
        { kind: 'arrow', x1: 10, y1: 50, x2: 140, y2: 50, label: 'F', color: 'orange' },
        { kind: 'rect', x: 160, y: 20, width: 100, height: 60, label: 'Box', color: '#123456' },
        { kind: 'circle', cx: 320, cy: 60, rx: 35, ry: 25, label: 'C', color: 'default' },
        {
          kind: 'polygon',
          points: [
            [40, 220],
            [120, 140],
            [200, 220],
          ],
          closed: true,
          label: 'T',
          color: 'blue',
        },
        { kind: 'text', x: 240, y: 180, text: 'Hello', color: 'red' },
      ],
    };

    const result = drawSketch(
      spec,
      { ...STYLE, color: 'ink.blue' },
      { width: 400, height: 300 },
      true,
    );
    expect(result.strokes.length).toBeGreaterThan(10);
    expect(result.strokes.every(isCanvasElement)).toBe(true);

    const colors = new Set(result.strokes.map((stroke) => stroke.color));
    expect(colors).toContain('ink.green');
    expect(colors).toContain('ink.orange');
    expect(colors).toContain('#123456');
    expect(colors).toContain('ink.blue');
    expect(colors).toContain('ink.red');
  });

  it('guards against empty items and invalid dimensions', () => {
    expect(
      drawSketch({ width: 300, height: 300, items: [] }, STYLE, { width: 300, height: 300 }),
    ).toEqual({
      strokes: [],
      size: { width: 0, height: 0 },
    });
    expect(
      drawSketch(
        { width: 0, height: 300, items: [{ kind: 'line', x1: 0, y1: 0, x2: 10, y2: 10 }] },
        STYLE,
        { width: 300, height: 300 },
      ),
    ).toEqual({ strokes: [], size: { width: 0, height: 0 } });
    expect(
      drawSketch(
        { width: 300, height: 300, items: [{ kind: 'line', x1: 0, y1: 0, x2: 10, y2: 10 }] },
        STYLE,
        { width: -10, height: 300 },
      ),
    ).toEqual({ strokes: [], size: { width: 0, height: 0 } });
  });

  it('clamps wide text inside grid cells so it stays inside cell bounds', () => {
    const spec: SketchSpec = {
      width: 300,
      height: 300,
      items: [
        {
          kind: 'grid',
          rows: 3,
          cols: 3,
          cells: [{ row: 1, col: 1, text: 'ABCDEFGHIJ' }],
        },
      ],
    };

    const result = drawSketch(spec, STYLE, { width: 300, height: 300 });
    const cellStrokes = result.strokes.filter((s) => s.width < 150 && s.height < 150);
    const cellBounds = rectUnion(cellStrokes)!;
    expect(cellBounds.width).toBeLessThan(100);
    expect(cellBounds.x).toBeGreaterThan(95);
    expect(cellBounds.x + cellBounds.width).toBeLessThan(205);
  });
});

describe('drawOverlaySketch', () => {
  const mapping = {
    worldRect: { x: 100, y: 200, width: 800, height: 600 },
    widthPx: 400,
    heightPx: 300,
  };

  it('maps image pixels 1:1 into canvas world coordinates without origin subtraction or thickness clamp', () => {
    const spec: SketchSpec = {
      width: 400,
      height: 300,
      coordinateSpace: 'image',
      image: 0,
      items: [
        {
          kind: 'line',
          x1: 50,
          y1: 50,
          x2: 150,
          y2: 50,
          color: 'red',
          strokeWidth: 4,
          opacity: 0.4,
          tool: 'highlighter',
        },
        {
          kind: 'circle',
          cx: 250,
          cy: 150,
          rx: 40,
          ry: 20,
          color: 'blue',
          strokeWidth: 3,
        },
      ],
    };

    const result = drawOverlaySketch(spec, mapping, STYLE);
    expect(result.strokes).toHaveLength(2);
    expect(result.strokes.every(isCanvasElement)).toBe(true);

    const [line, circle] = result.strokes;
    expect(line?.color).toBe('ink.red');
    expect(line?.tool).toBe('highlighter');
    expect(line?.opacity).toBeCloseTo(0.4);
    expect(line?.size).toBeCloseTo(8);
    expect(line!.x + line!.width / 2).toBeCloseTo(300, 0);
    expect(line!.y + line!.height / 2).toBeCloseTo(300, 0);
    expect(line!.width).toBeCloseTo(208, 0);

    expect(circle?.color).toBe('ink.blue');
    expect(circle!.x + circle!.width / 2).toBeCloseTo(600, 0);
    expect(circle!.y + circle!.height / 2).toBeCloseTo(500, 0);
    expect(circle!.width).toBeCloseTo(166, 0);
    expect(circle!.height).toBeCloseTo(86, 0);
  });

  it('supports arcs, dashed strokes, and aligned sized text', () => {
    const spec: SketchSpec = {
      width: 400,
      height: 300,
      coordinateSpace: 'image',
      items: [
        { kind: 'line', x1: 20, y1: 20, x2: 220, y2: 20, dashed: true, color: 'green' },
        {
          kind: 'arc',
          cx: 200,
          cy: 150,
          r: 50,
          startDeg: 0,
          endDeg: 90,
          dashed: true,
          label: '90',
          color: 'orange',
        },
        {
          kind: 'text',
          x: 200,
          y: 240,
          text: 'Center',
          fontSize: 18,
          align: 'center',
          color: 'red',
        },
      ],
    };

    const result = drawOverlaySketch(spec, mapping, STYLE);
    expect(result.strokes.every(isCanvasElement)).toBe(true);
    const greenDashes = result.strokes.filter((s) => s.color === 'ink.green');
    expect(greenDashes.length).toBeGreaterThan(5);
    const orangeArc = result.strokes.filter((s) => s.color === 'ink.orange');
    expect(orangeArc.length).toBeGreaterThan(3);
    const redText = result.strokes.filter((s) => s.color === 'ink.red');
    const textBounds = rectUnion(redText)!;
    expect(Math.abs(textBounds.x + textBounds.width / 2 - 500)).toBeLessThan(15);
  });

  it('sweeps short arcs across 0/360 instead of wrapping the long way around', () => {
    const spec: SketchSpec = {
      width: 400,
      height: 300,
      coordinateSpace: 'image',
      items: [{ kind: 'arc', cx: 200, cy: 150, r: 50, startDeg: 335, endDeg: 0, color: 'blue' }],
    };

    const result = drawOverlaySketch(spec, mapping, STYLE);
    const centerX = mapping.worldRect.x + 200 * (mapping.worldRect.width / mapping.widthPx);
    expect(result.strokes.length).toBeGreaterThan(0);
    for (const stroke of result.strokes) {
      expect(stroke.color).toBe('ink.blue');
      expect(stroke.x).toBeGreaterThan(centerX);
    }

    const negSpec: SketchSpec = {
      width: 400,
      height: 300,
      coordinateSpace: 'image',
      items: [{ kind: 'arc', cx: 200, cy: 150, r: 50, startDeg: -90, endDeg: 0, color: 'blue' }],
    };
    const posSpec: SketchSpec = {
      width: 400,
      height: 300,
      coordinateSpace: 'image',
      items: [{ kind: 'arc', cx: 200, cy: 150, r: 50, startDeg: 270, endDeg: 0, color: 'blue' }],
    };
    expect(drawOverlaySketch(negSpec, mapping, STYLE).strokes.map((s) => s.points)).toEqual(
      drawOverlaySketch(posSpec, mapping, STYLE).strokes.map((s) => s.points),
    );
  });

  it('preserves opacity zero and bounds huge dashed circles and multi-turn arcs', () => {
    const spec: SketchSpec = {
      width: 400,
      height: 300,
      coordinateSpace: 'image',
      items: [
        { kind: 'line', x1: 10, y1: 10, x2: 90, y2: 10, opacity: 0, color: 'red' },
        { kind: 'arc', cx: 200, cy: 150, r: 50, startDeg: 0, endDeg: 36000, color: 'blue' },
        { kind: 'circle', cx: 200, cy: 150, rx: 5000, ry: 5000, dashed: true, color: 'green' },
      ],
    };
    const singleTurnSpec: SketchSpec = {
      width: 400,
      height: 300,
      coordinateSpace: 'image',
      items: [{ kind: 'arc', cx: 200, cy: 150, r: 50, startDeg: 0, endDeg: 360, color: 'blue' }],
    };
    const singleTurn = drawOverlaySketch(singleTurnSpec, mapping, STYLE);
    const result = drawOverlaySketch(spec, mapping, STYLE);
    expect(result.strokes.some((s) => s.opacity === 0)).toBe(true);
    const blueStrokes = result.strokes.filter((s) => s.color === 'ink.blue');
    expect(blueStrokes).toHaveLength(1);
    expect(blueStrokes[0]!.points.length).toBeGreaterThan(0);
    expect(blueStrokes[0]!.points.length).toBe(singleTurn.strokes[0]!.points.length);
    const greenStrokes = result.strokes.filter((s) => s.color === 'ink.green');
    expect(greenStrokes.length).toBeGreaterThan(0);
    expect(greenStrokes.length).toBeLessThanOrEqual(505);
  });

  it('clamps overlay text to a readable floor relative to surrounding letter height', () => {
    const tightMapping = {
      worldRect: { x: 0, y: 0, width: 450, height: 360 },
      widthPx: 1000,
      heightPx: 800,
    };
    const spec: SketchSpec = {
      width: 1000,
      height: 800,
      coordinateSpace: 'image',
      items: [{ kind: 'text', x: 500, y: 400, text: 'mg', fontSize: 22, color: 'red' }],
    };

    const result = drawOverlaySketch(spec, tightMapping, { ...STYLE, letterHeight: 24 });
    const bounds = rectUnion(result.strokes)!;
    expect(bounds.height).toBeGreaterThanOrEqual(24 * 0.72);
  });

  it('normalizes LaTeX Greek and math commands in sketch text and labels', () => {
    const rawSpec: SketchSpec = {
      width: 400,
      height: 300,
      coordinateSpace: 'image',
      items: [
        { kind: 'text', x: 100, y: 100, text: 'mg sin(\\theta)', color: 'red' },
        { kind: 'text', x: 200, y: 180, text: '$\\theta$', color: 'blue' },
      ],
    };
    const unicodeSpec: SketchSpec = {
      width: 400,
      height: 300,
      coordinateSpace: 'image',
      items: [
        { kind: 'text', x: 100, y: 100, text: 'mg sin(θ)', color: 'red' },
        { kind: 'text', x: 200, y: 180, text: 'θ', color: 'blue' },
      ],
    };

    const actual = drawOverlaySketch(rawSpec, mapping, STYLE);
    const expected = drawOverlaySketch(unicodeSpec, mapping, STYLE);
    expect(actual.strokes).toHaveLength(expected.strokes.length);
    const actualBounds = rectUnion(actual.strokes)!;
    const expectedBounds = rectUnion(expected.strokes)!;
    expect(Math.abs(actualBounds.width - expectedBounds.width)).toBeLessThan(2);
    expect(Math.abs(actualBounds.height - expectedBounds.height)).toBeLessThan(2);
  });
});
