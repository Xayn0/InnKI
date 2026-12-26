import { nanoid } from 'nanoid';
import { getStroke, type StrokeOptions } from 'perfect-freehand';
import { rectUnion } from './geometry';
import type { InkColor, InkTool, Point, StrokeElement } from './types';

export interface StrokeStyle {
  tool: InkTool;
  color: InkColor;
  size: number;
  simulatePressure: boolean;
}

const POINT_STRIDE = 3;

export const PEN_THINNING = 0.62;

const FREEHAND_OPTIONS: Record<InkTool, StrokeOptions> = {
  pen: { thinning: PEN_THINNING, smoothing: 0.5, streamline: 0.35 },

  highlighter: {
    thinning: 0,
    smoothing: 0.5,
    streamline: 0.4,
    start: { cap: false },
    end: { cap: false },
  },
};

const OUTLINE_SCALE = 4;

const ROUNDING_SLACK = 0.05;

export function strokeOutline(points: readonly number[], style: StrokeStyle): Point[] {
  const input: Array<[number, number, number]> = [];
  forEachSample(points, (x, y, pressure) =>
    input.push([x * OUTLINE_SCALE, y * OUTLINE_SCALE, pressure]),
  );
  const outline = getStroke(input, {
    ...FREEHAND_OPTIONS[style.tool],
    size: style.size * OUTLINE_SCALE,
    simulatePressure: style.simulatePressure,

    last: true,
  });
  return outline.map(([x, y]) => ({ x: x / OUTLINE_SCALE, y: y / OUTLINE_SCALE }));
}

export function inkOutline(stroke: StrokeElement): Point[] {
  const nearest = { x: Infinity, y: Infinity };
  forEachSample(stroke.points, (x, y) => {
    nearest.x = Math.min(nearest.x, x);
    nearest.y = Math.min(nearest.y, y);
  });
  const margin = stroke.size / 2 - ROUNDING_SLACK;
  return clipOutline(strokeOutline(stroke.points, stroke), {
    x: nearest.x < margin ? 0 : -Infinity,
    y: nearest.y < margin ? 0 : -Infinity,
  });
}

export function createStrokeElement(points: readonly number[], style: StrokeStyle): StrokeElement {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  forEachSample(points, (x, y) => {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  });

  const x = round(minX - style.size / 2);
  const y = round(minY - style.size / 2);
  const relative: number[] = [];
  forEachSample(points, (px, py, pressure) =>
    relative.push(round(px - x), round(py - y), round(pressure)),
  );
  return {
    ...style,
    id: nanoid(),
    type: 'stroke',
    author: 'user',
    createdAt: Date.now(),
    x,
    y,
    width: round(maxX - minX + style.size),
    height: round(maxY - minY + style.size),
    points: relative,
  };
}

export function cutStroke(stroke: StrokeElement, corner: Point): StrokeElement | null {
  const edge = { x: corner.x - stroke.x, y: corner.y - stroke.y };
  if (edge.x <= 0 && edge.y <= 0) return stroke;
  const outline = clipOutline(strokeOutline(stroke.points, stroke), edge);
  const ink = rectUnion(outline.map(({ x, y }) => ({ x, y, width: 0, height: 0 })));
  if (!ink || ink.width === 0 || ink.height === 0) return null;
  return {
    ...stroke,
    x: round(stroke.x + ink.x),
    y: round(stroke.y + ink.y),
    width: round(ink.width),
    height: round(ink.height),
    points: shiftSamples(stroke.points, { x: -ink.x, y: -ink.y }),
  };
}

export function resizeStroke(stroke: StrokeElement, size: number): StrokeElement {
  const growth = (size - stroke.size) / 2;
  return {
    ...stroke,
    size,
    x: round(stroke.x - growth),
    y: round(stroke.y - growth),
    width: round(stroke.width + 2 * growth),
    height: round(stroke.height + 2 * growth),
    points: shiftSamples(stroke.points, { x: growth, y: growth }),
  };
}

function shiftSamples(points: readonly number[], offset: Point): number[] {
  const shifted: number[] = [];
  forEachSample(points, (x, y, pressure) =>
    shifted.push(round(x + offset.x), round(y + offset.y), pressure),
  );
  return shifted;
}

function clipOutline(polygon: readonly Point[], edge: Point): Point[] {
  return clipAxis(clipAxis(polygon, 'x', edge.x), 'y', edge.y);
}

function clipAxis(polygon: readonly Point[], axis: 'x' | 'y', edge: number): Point[] {
  return polygon.flatMap((point, index) => {
    const before = polygon.at(index - 1) ?? point;
    const isInside = point[axis] >= edge;
    if (isInside === before[axis] >= edge) return isInside ? [point] : [];
    const share = (edge - before[axis]) / (point[axis] - before[axis]);
    const crossing = {
      x: before.x + (point.x - before.x) * share,
      y: before.y + (point.y - before.y) * share,
      [axis]: edge,
    };
    return isInside ? [crossing, crossing, point] : [crossing, crossing];
  });
}

export function forEachSample(
  points: readonly number[],
  visit: (x: number, y: number, pressure: number) => void,
): void {
  for (let i = 0; i + 2 < points.length; i += POINT_STRIDE) {
    visit(points[i]!, points[i + 1]!, points[i + 2]!);
  }
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}
