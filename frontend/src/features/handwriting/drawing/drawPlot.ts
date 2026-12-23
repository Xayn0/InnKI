/**
 * Draws a function plot by hand: two axes with arrows, a few ticks and the curves with their names
 * next to them. No grid and no legend.
 */
import type { PlotSpec, Point, Rect } from '@/features/canvas/model/types';
import { distance, rectContainsPoint } from '@/features/canvas/model/geometry';
import { clamp } from '@/shared/lib/clamp';
import { combine, lineArt, type Box, type Placed } from '../layout/box';
import { writeText } from '../layout/writeText';
import { turnBetween } from '../pen/curve';
import type { Hand } from '../pen/Hand';
import type { PenLine } from '../pen/line';
import { arrowhead, looseLine } from '../pen/shapes';

/** All lengths are relative to the height of a capital. */
const WIDTH = 13;
const NARROWEST = 6;
const ASPECT = 0.66;
const TICK_SIZE = 0.62;
const TICK_SPACING = { x: 2.6, y: 1.9 };
/** Curves are drawn through points that are this far apart, or closer where they bend. */
const CURVE_STEP = { straight: 0.8, bent: 0.2 };
/** In radians. */
const BEND = 0.3;

type Range = readonly [min: number, max: number];

/** Where the values are on the page. */
interface Axes {
  area: Rect;
  x(value: number): number;
  y(value: number): number;
}

/** `names` are the labels of the curves, already written. Empty if there is only one curve. */
export function drawPlot(
  plot: PlotSpec,
  names: readonly Box[],
  size: number,
  maxWidth: number,
  hand: Hand,
): Box {
  const widestName = Math.max(0, ...names.map((name) => name.width));
  const free = maxWidth - widestName - size;
  const width = clamp(free, NARROWEST * size, WIDTH * size);
  const xRange = widen(plot.xRange);
  const yRange = plot.yRange ? widen(plot.yRange) : rangeOfValues(plot);
  const area = { x: 0, y: 0, width, height: width * ASPECT };
  const axes: Axes = {
    area,
    x: (value) => ((value - xRange[0]) / (xRange[1] - xRange[0])) * area.width,
    y: (value) => ((yRange[1] - value) / (yRange[1] - yRange[0])) * area.height,
  };
  const curves = plot.series.map(({ points }) => curveLines(points, axes, size, hand));
  return combine([
    ...drawAxes(plot, xRange, yRange, axes, size, hand),
    lineArt(curves.flat()),
    ...placeNames(names, curves, size),
  ]);
}

function drawAxes(
  plot: PlotSpec,
  xRange: Range,
  yRange: Range,
  { area, x, y }: Axes,
  size: number,
  hand: Hand,
): Placed[] {
  // Through the origin if it is in view, else at the edge.
  const origin = { x: x(clamp(0, ...xRange)), y: y(clamp(0, ...yRange)) };
  const right = { x: area.width + 0.5 * size, y: origin.y };
  const top = { x: origin.x, y: -0.5 * size };
  const lines = [
    looseLine({ x: -0.3 * size, y: origin.y }, right, size, hand),
    arrowhead(right, 0, size, hand),
    looseLine({ x: origin.x, y: area.height + 0.3 * size }, top, size, hand),
    arrowhead(top, -Math.PI / 2, size, hand),
  ];
  const parts: Placed[] = [];
  const tick = 0.13 * size;
  const write = (text: string) => writeText(text, { size: TICK_SIZE * size }, hand);
  for (const value of ticks(xRange, area.width / (TICK_SPACING.x * size))) {
    const at = x(value);
    // The name of the axis is there.
    if (at > area.width - 0.6 * size) continue;
    lines.push(looseLine({ x: at, y: origin.y - tick }, { x: at, y: origin.y + tick }, size, hand));
    const label = write(formatTick(value));
    parts.push({ box: label, x: at - label.width / 2, y: origin.y + 0.35 * size + label.ascent });
  }
  for (const value of ticks(yRange, area.height / (TICK_SPACING.y * size))) {
    const at = y(value);
    lines.push(looseLine({ x: origin.x - tick, y: at }, { x: origin.x + tick, y: at }, size, hand));
    const label = write(formatTick(value));
    parts.push({ box: label, x: origin.x - 0.35 * size - label.width, y: at + label.ascent / 2 });
  }
  if (plot.xLabel) {
    const name = writeText(plot.xLabel, { size, letters: 'math' }, hand);
    parts.push({ box: name, x: right.x - name.width, y: right.y + 0.45 * size + name.ascent });
  }
  if (plot.yLabel) {
    const name = writeText(plot.yLabel, { size, letters: 'math' }, hand);
    parts.push({ box: name, x: top.x + 0.45 * size, y: top.y + 0.6 * size });
  }
  return [lineArt(lines), ...parts];
}

/** One line for each part of the curve that is defined and in view. */
function curveLines(
  points: PlotSpec['series'][number]['points'],
  axes: Axes,
  size: number,
  hand: Hand,
): PenLine[] {
  const runs: Point[][] = [[]];
  for (const [x, y] of points) {
    const point = { x: axes.x(x), y: y === null ? NaN : axes.y(y) };
    if (rectContainsPoint(axes.area, point)) runs.at(-1)?.push(point);
    else runs.push([]);
  }
  return runs.filter((run) => run.length > 1).map((run) => ({ points: thinOut(run, size, hand) }));
}

/** Drops samples that are close together: a hand does not follow each of them. */
function thinOut(run: readonly Point[], size: number, hand: Hand): Point[] {
  const kept: Point[] = [];
  run.forEach((point, index) => {
    const last = kept.at(-1);
    const next = run[index + 1];
    if (last && next) {
      const step = turnBetween(last, point, next) > BEND ? CURVE_STEP.bent : CURVE_STEP.straight;
      if (distance(last, point) < step * size) return;
    }
    kept.push(point);
  });
  const sway = 0.03 * size;
  return kept.map(({ x, y }) => ({ x: x + hand.vary(sway), y: y + hand.vary(sway) }));
}

/** At the right end of each curve, beyond the axis, and moved down where two would overlap. */
function placeNames(
  names: readonly Box[],
  curves: ReadonlyArray<readonly PenLine[]>,
  size: number,
): Placed[] {
  let free = -Infinity;
  return names
    .map((box, index) => ({ box, end: curves[index]?.at(-1)?.points.at(-1) ?? { x: 0, y: 0 } }))
    .toSorted((a, b) => a.end.y - b.end.y)
    .map(({ box, end }) => {
      const y = Math.max(end.y + 0.3 * size, free + box.ascent);
      free = y + box.descent + 0.2 * size;
      return { box, x: end.x + 0.9 * size, y };
    });
}

/* -------------------------------------------- Ranges -------------------------------------------- */

function rangeOfValues({ series }: PlotSpec): Range {
  const values = series.flatMap(({ points }) => points.flatMap(([, y]) => y ?? []));
  if (values.length === 0) return [-1, 1];
  const min = values.reduce((a, b) => Math.min(a, b));
  const max = values.reduce((a, b) => Math.max(a, b));
  const air = (max - min) * 0.05;
  return widen([min - air, max + air]);
}

/** A constant function still needs an axis with some height. */
function widen([min, max]: Range): Range {
  if (min < max) return [min, max];
  const half = Math.abs(min) / 2 || 1;
  return [min - half, min + half];
}

/** Round numbers in the range, about `count` of them. The axes cross at 0, so that has none. */
export function ticks([min, max]: Range, count: number): number[] {
  const rough = (max - min) / Math.max(1, count);
  const power = 10 ** Math.floor(Math.log10(rough));
  const step =
    power * (rough > 7.5 * power ? 10 : rough > 3.5 * power ? 5 : rough > 1.5 * power ? 2 : 1);
  const values: number[] = [];
  for (let index = Math.ceil(min / step); index * step <= max; index += 1) {
    if (index !== 0) values.push(Number((index * step).toPrecision(6)));
  }
  return values;
}

function formatTick(value: number): string {
  return String(value).replace('-', '−');
}
