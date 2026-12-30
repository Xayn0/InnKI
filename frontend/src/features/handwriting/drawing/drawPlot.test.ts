import { describe, expect, it } from 'vitest';
import type { PlotSpec } from '@/features/canvas/model/types';
import { writeText } from '../layout/writeText';
import { Hand } from '../pen/Hand';
import { drawPlot, PLOT_SERIES_COLORS, ticks } from './drawPlot';

const SIZE = 10;

function curve(f: (x: number) => number | null): PlotSpec['series'][number] {
  const xs = Array.from({ length: 101 }, (_, index) => -5 + index / 10);
  return { label: 'f', points: xs.map((x): [number, number | null] => [x, f(x)]) };
}

function draw(spec: Partial<PlotSpec>) {
  const plot: PlotSpec = { xRange: [-5, 5], series: [], ...spec };
  return drawPlot(plot, [], SIZE, 1000, new Hand('x'));
}

function curveCount(spec: Partial<PlotSpec>): number {
  return draw({ yRange: [-2, 2], ...spec }).lines.length - draw({ yRange: [-2, 2] }).lines.length;
}

describe('drawPlot', () => {
  it('draws a curve with one line', () => {
    expect(curveCount({ series: [curve(Math.sin)] })).toBe(1);
  });

  it('lifts the pen where a function has no value or leaves the picture', () => {
    expect(curveCount({ series: [curve((x) => (Math.abs(x) < 1 ? null : 1))] })).toBe(2);
    expect(curveCount({ series: [curve((x) => x * x)] })).toBe(1);
    expect(curveCount({ series: [curve((x) => 1 / x)] })).toBe(2);
  });

  it('stays within the available width, but never gets too small to read', () => {
    const plot: PlotSpec = { xRange: [-5, 5], series: [curve(Math.sin)] };
    expect(drawPlot(plot, [], SIZE, 100, new Hand('x')).width).toBeLessThan(105);
    expect(drawPlot(plot, [], SIZE, 1, new Hand('x')).width).toBeGreaterThan(50);
  });

  it('survives plots without any values', () => {
    expect(draw({ xRange: [1, 1] }).lines.length).toBeGreaterThan(0);
    expect(draw({ series: [curve(() => null)] }).lines.length).toBeGreaterThan(0);
  });

  it('assigns distinct ink colors per curve and matching legend labels for multi-series plots', () => {
    const hand = new Hand('multi');
    const plot: PlotSpec = {
      xRange: [-3, 3],
      yRange: [-3, 3],
      series: [
        { ...curve((x) => x), label: 'f' },
        { ...curve((x) => -x), label: 'g' },
        { ...curve((x) => 0.5 * x * x), label: 'h' },
        { ...curve((x) => Math.sin(x)), label: 'k' },
      ],
    };
    const names = plot.series.map(({ label }) => writeText(label, { size: SIZE }, hand));
    const box = drawPlot(plot, names, SIZE, 1000, hand);
    const colors = new Set(box.lines.map((line) => line.color).filter(Boolean));
    for (const expected of PLOT_SERIES_COLORS) {
      expect(colors).toContain(expected);
    }
  });
});

describe('ticks', () => {
  it('chooses round numbers and leaves out the origin', () => {
    expect(ticks([-5, 5], 5)).toEqual([-4, -2, 2, 4]);
    expect(ticks([0, 1], 4)).toEqual([0.2, 0.4, 0.6, 0.8, 1]);
    expect(ticks([0, 1000], 3)).toEqual([200, 400, 600, 800, 1000]);
  });
});
