import type { PlotSpec, Point, Rect, Size } from '@/features/canvas/model/types';
import { clamp } from '@/shared/lib/clamp';
import { niceTicks } from './ticks';

export const TICK_FONT_SIZE = 12;

export interface PlotTick {
  at: number;
  text: string;
}

export interface PlotDrawing extends Size {
  area: Rect;
  xTicks: PlotTick[];
  yTicks: PlotTick[];

  origin: { x?: number; y?: number };
  curves: PlotCurve[];
}

export interface PlotCurve {
  label: string;
  path: string;

  dots: Point[];
}

type Range = readonly [min: number, max: number];

const ASPECT = 0.62;
const TICK_SPACING = { x: 64, y: 44 };
const MARGIN = { top: 10, right: 12, bottom: 24 };

export function drawPlot(spec: PlotSpec, width: number): PlotDrawing {
  const height = Math.round(width * ASPECT);
  const xRange = widen(spec.xRange);
  const yRange = spec.yRange ? widen(spec.yRange) : fitRange(spec);

  const innerHeight = height - MARGIN.top - MARGIN.bottom;
  const yTicks = niceTicks(...yRange, innerHeight / TICK_SPACING.y);
  const longest = Math.max(1, ...yTicks.values.map((value) => yTicks.format(value).length));
  const left = longest * TICK_FONT_SIZE * 0.6 + 8;
  const area: Rect = {
    x: left,
    y: MARGIN.top,
    width: width - left - MARGIN.right,
    height: innerHeight,
  };
  const xTicks = niceTicks(...xRange, area.width / TICK_SPACING.x);

  const toX = (x: number) => area.x + ((x - xRange[0]) / (xRange[1] - xRange[0])) * area.width;
  const toY = (y: number) =>
    area.y + area.height - ((y - yRange[0]) / (yRange[1] - yRange[0])) * area.height;
  return {
    width,
    height,
    area,
    xTicks: xTicks.values.map((value) => ({ at: toX(value), text: xTicks.format(value) })),
    yTicks: yTicks.values.map((value) => ({ at: toY(value), text: yTicks.format(value) })),
    origin: {
      x: contains(xRange, 0) ? toX(0) : undefined,
      y: contains(yRange, 0) ? toY(0) : undefined,
    },
    curves: spec.series.map(({ label, points }) => ({
      label,

      ...toCurve(points, toX, (y) => clamp(toY(y), -height, 2 * height)),
    })),
  };
}

function toCurve(
  points: PlotSpec['series'][number]['points'],
  toX: (x: number) => number,
  toY: (y: number) => number,
): Pick<PlotCurve, 'path' | 'dots'> {
  const runs: Point[][] = [[]];
  for (const [x, y] of points) {
    if (y === null || !Number.isFinite(y)) runs.push([]);
    else runs.at(-1)?.push({ x: toX(x), y: toY(y) });
  }
  return {
    path: runs
      .filter((run) => run.length > 1)
      .map((run) => `M${run.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join('L')}`)
      .join(''),
    dots: runs.flatMap((run) => (run.length === 1 ? run : [])),
  };
}

function fitRange({ series }: PlotSpec): Range {
  const values = series.flatMap(({ points }) => points.flatMap(([, y]) => y ?? []));
  const min = values.reduce((a, b) => Math.min(a, b), Infinity);
  const max = values.reduce((a, b) => Math.max(a, b), -Infinity);
  if (min > max) return [-1, 1];
  const air = (max - min) * 0.06;
  return widen([min - air, max + air]);
}

function widen([min, max]: readonly [number, number]): Range {
  if (min < max) return [min, max];
  const half = Math.abs(min) / 2 || 1;
  return [min - half, min + half];
}

function contains([min, max]: Range, value: number): boolean {
  return min <= value && value <= max;
}
