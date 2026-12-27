import { describe, expect, it } from 'vitest';
import { isCanvasElement, rectUnion } from '@/features/canvas';
import type { SketchSpec } from '@/features/canvas/model/types';
import type { HandwritingStyle } from '../index';
import { drawSketch } from './drawSketch';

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
