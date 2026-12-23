import { describe, expect, it } from 'vitest';
import type { Point } from '@/features/canvas/model/types';
import { lengthBetween, sampleCurve } from './curve';

function nearest(points: readonly Point[], target: Point): number {
  return Math.min(...points.map((point) => lengthBetween(point, target)));
}

describe('sampleCurve', () => {
  const arc = [
    { x: 0, y: 0 },
    { x: 10, y: 20 },
    { x: 30, y: 20 },
    { x: 40, y: 0 },
  ];

  it('passes through every point, in small steps', () => {
    const samples = sampleCurve(arc, 5);
    for (const point of arc) expect(nearest(samples, point)).toBeLessThan(1e-9);
    const steps = samples.slice(1).map((sample, index) => lengthBetween(sample, samples[index]!));
    expect(Math.max(...steps)).toBeLessThan(6);
  });

  it('bulges out between points of a curve, and is straight between corners', () => {
    const top = Math.max(...sampleCurve(arc, 5).map(({ y }) => y));
    expect(top).toBeGreaterThan(21);
    const cornered = arc.map((point) => ({ ...point, corner: true }));
    expect(Math.max(...sampleCurve(cornered, 5).map(({ y }) => y))).toBeCloseTo(20);
  });

  it('handles lines that are hardly there', () => {
    const point = { x: 1, y: 2 };
    expect(sampleCurve([], 5)).toEqual([]);
    expect(sampleCurve([point], 5)).toEqual([point]);
    expect(sampleCurve([point, point, point], 5).every(({ x, y }) => x === 1 && y === 2)).toBe(
      true,
    );
  });
});
