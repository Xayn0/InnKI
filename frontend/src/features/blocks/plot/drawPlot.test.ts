import { describe, expect, it } from 'vitest';
import type { PlotSpec } from '@/features/canvas/model/types';
import { drawPlot } from './drawPlot';
import { niceTicks } from './ticks';

function labels(min: number, max: number, target: number): string[] {
  const ticks = niceTicks(min, max, target);
  return ticks.values.map(ticks.format);
}

describe('niceTicks', () => {
  it('uses round steps inside the range', () => {
    expect(labels(-2, 5, 6)).toEqual(['−2', '−1', '0', '1', '2', '3', '4', '5']);
    expect(labels(0, 97, 5)).toEqual(['0', '20', '40', '60', '80']);
  });

  it('shows as many decimals as the step needs, without rounding noise', () => {
    expect(labels(0, 1, 5)).toEqual(['0.0', '0.2', '0.4', '0.6', '0.8', '1.0']);
  });

  it('writes very large and very small numbers with powers of ten', () => {
    expect(labels(0, 1_000_000, 2)).toEqual(['0', '5·10⁵', '1·10⁶']);
    expect(labels(0, 0.0004, 2)).toEqual(['0', '2·10⁻⁴', '4·10⁻⁴']);
  });
});

describe('drawPlot', () => {
  const plot = (
    points: Array<[number, number | null]>,
    extra: Partial<PlotSpec> = {},
  ): PlotSpec => ({
    xRange: [0, 4],
    series: [{ label: 'f', points }],
    ...extra,
  });

  it('interrupts the curve at gaps', () => {
    const { curves } = drawPlot(
      plot([
        [0, 1],
        [1, 2],
        [2, null],
        [3, 2],
        [4, 1],
      ]),
      400,
    );
    expect(curves[0]!.path.match(/M/g)).toHaveLength(2);
  });

  it('shows a sample between two gaps as a dot', () => {
    const { curves } = drawPlot(
      plot([
        [0, null],
        [2, 5],
        [4, null],
      ]),
      400,
    );
    expect(curves[0]).toMatchObject({ path: '', dots: [expect.any(Object)] });
  });

  it('fits the y axis to the data unless a range is given', () => {
    const points: Array<[number, number]> = [
      [0, 0],
      [4, 10],
    ];
    expect(drawPlot(plot(points), 400).yTicks.at(-1)?.text).toBe('10');
    expect(drawPlot(plot(points, { yRange: [0, 2] }), 400).yTicks.at(-1)?.text).toBe('2.0');
  });

  it('handles constant functions and plots without any value', () => {
    const constant = drawPlot(
      plot([
        [0, 3],
        [4, 3],
      ]),
      400,
    );
    expect(constant.curves[0]!.path).not.toContain('NaN');
    expect(drawPlot(plot([[0, null]]), 400).yTicks.length).toBeGreaterThan(1);
  });

  it('marks the axes only when zero is in range', () => {
    const { origin } = drawPlot(plot([[0, 5]], { yRange: [4, 6] }), 400);
    expect(origin.x).toBeDefined();
    expect(origin.y).toBeUndefined();
  });
});
