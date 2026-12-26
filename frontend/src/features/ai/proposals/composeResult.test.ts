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
});
