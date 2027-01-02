import { describe, expect, it } from 'vitest';
import { rectsIntersect } from '@/features/canvas';
import { contextWith, rect, sceneOf, stroke } from '../testing/fixtures';
import { placeMark } from './placeMark';

describe('placeMark', () => {
  it('pushes check and cross marks past rightmost strokes when target sub-box is underestimated', () => {
    const lineStrokes = [
      stroke('s1', rect(100, 100, 80, 32)),
      stroke('s2', rect(190, 100, 90, 32)),
      stroke('s3', rect(290, 100, 70, 32)),
    ];
    const scene = sceneOf(...lineStrokes);
    const context = contextWith([
      {
        id: 'ink-1',
        bounds: rect(100, 100, 260, 32),
        elementIds: ['s1', 's2', 's3'],
      },
    ]);

    const result = placeMark(
      {
        id: 'p-1',
        kind: 'annotate',
        target: { regionId: 'ink-1', rect: rect(100, 100, 120, 32) },
        style: 'cross',
        note: 'check sign',
        color: 'red',
      },
      context,
      { scene, viewport: rect(0, 0, 1000, 800), zoom: 1, pending: [] },
    );

    expect(result?.kind).toBe('mark');
    if (result?.kind !== 'mark') return;
    const { x, y, width, height, scale = 1, color } = result.element;
    expect(color).toBe('ink.red');
    const size = Math.min(26, Math.max(16, (height / scale) * 0.6)) * scale;
    const glyphBox = {
      x: x + width + 10 * scale,
      y: y + (height - size) / 2,
      width: size,
      height: size,
    };
    for (const s of lineStrokes) {
      expect(rectsIntersect(glyphBox, s)).toBe(false);
    }
    expect(glyphBox.x).toBeGreaterThan(360);
  });
});
