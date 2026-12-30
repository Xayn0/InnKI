import { describe, expect, it, vi } from 'vitest';
import { composeResult, type Writers } from './composeResult';

describe('composeResult handwriting inside tiny frames', () => {
  it('stays handwritten instead of silently falling back to typed blocks when fitToBox finds nothing', async () => {
    const stroke = {
      id: 's1',
      type: 'stroke' as const,
      author: 'ai' as const,
      createdAt: 0,
      x: 0,
      y: 0,
      width: 20,
      height: 10,
      color: 'ink.default' as const,
      size: 2,
      tool: 'pen' as const,
      simulatePressure: true,
      points: [0, 0, 0.5, 20, 10, 0.5],
    };
    const writers: Writers = {
      size: vi.fn(async () => ({ width: 200, height: 100 })),
      measure: vi.fn(async (_data, _style, ems) => ems.map(() => ({ width: 500, height: 500 }))),
      write: vi.fn(async () => ({ strokes: [stroke], size: { width: 20, height: 10 } })),
    };

    const result = await composeResult(
      { kind: 'markdown', markdown: 'Hello' },
      {
        style: 'handwriting',
        place: null,
        fitInside: { x: 0, y: 0, width: 40, height: 20 },
        surroundings: {
          scene: { version: 1, paper: 'dots', elements: {}, order: [] },
          viewport: { x: 0, y: 0, width: 800, height: 600 },
          zoom: 1,
          pending: [],
        },
      },
      writers,
    );

    expect(writers.write).toHaveBeenCalled();
    expect(result.placeAt({ x: 0, y: 0 }).elements[0]?.type).toBe('stroke');
  });

  it('scales pen thickness down when letters shrink below surrounding handwriting height', async () => {
    const bigStroke = {
      id: 'big',
      type: 'stroke' as const,
      author: 'user' as const,
      createdAt: 0,
      x: 0,
      y: 0,
      width: 20,
      height: 100,
      color: 'ink.default' as const,
      size: 10,
      tool: 'pen' as const,
      simulatePressure: false,
      points: [0, 0, 0.5, 20, 100, 0.5],
    };
    const bigStrokes = Array.from({ length: 6 }, (_, i) => ({
      ...bigStroke,
      id: `big-${i}`,
      x: i * 30,
    }));
    let capturedSize = 0;
    const writers: Writers = {
      size: vi.fn(async () => ({ width: 200, height: 100 })),
      measure: vi.fn(async (_data, _style, ems) => ems.map(() => ({ width: 10, height: 4 }))),
      write: vi.fn(async (_data, style) => {
        capturedSize = style.size;
        return { strokes: [bigStroke], size: { width: 40, height: 20 } };
      }),
    };

    await composeResult(
      { kind: 'markdown', markdown: 'Hi' },
      {
        style: 'handwriting',
        place: {
          anchor: { x: 0, y: 0, width: 200, height: 100 },
          strokes: bigStrokes,
          lines: null,
        },
        fitInside: { x: 0, y: 0, width: 50, height: 40 },
        surroundings: {
          scene: {
            version: 1,
            paper: 'dots',
            elements: Object.fromEntries(bigStrokes.map((s) => [s.id, s])),
            order: bigStrokes.map((s) => s.id),
          },
          viewport: { x: 0, y: 0, width: 800, height: 600 },
          zoom: 1,
          pending: [],
        },
      },
      writers,
    );

    expect(capturedSize).toBeLessThan(3);
  });

  it('never shrinks typed blocks below the 0.65 readability scale floor', async () => {
    const writers: Writers = {
      size: vi.fn(async () => ({ width: 480, height: 320 })),
      sizeAt: vi.fn(async (_data, widths: readonly number[]) =>
        widths.map((w) => ({ width: w, height: 300 })),
      ),
      write: vi.fn(async () => ({ strokes: [], size: { width: 0, height: 0 } })),
    };

    const result = await composeResult(
      { kind: 'markdown', markdown: 'Important notes' },
      {
        style: 'typed',
        place: null,
        fitInside: { x: 0, y: 0, width: 120, height: 60 },
        surroundings: {
          scene: { version: 1, paper: 'dots', elements: {}, order: [] },
          viewport: { x: 0, y: 0, width: 800, height: 600 },
          zoom: 1,
          pending: [],
        },
      },
      writers,
    );
    const blockEl = result.placeAt({ x: 0, y: 0 }).elements[0];
    expect(blockEl?.type).toBe('block');
    if (blockEl?.type === 'block') {
      expect(blockEl.scale).toBeGreaterThanOrEqual(0.65);
    }
  });
});
