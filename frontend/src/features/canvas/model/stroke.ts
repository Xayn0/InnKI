/**
 * Stroke geometry: turning raw pointer samples into a stored StrokeElement, and a stroke into
 * the filled outline that is painted (via perfect-freehand).
 */
import { nanoid } from 'nanoid';
import { getStroke, type StrokeOptions } from 'perfect-freehand';
import type { InkColor, InkTool, Point, StrokeElement } from './types';

/** Everything that decides how a stroke looks, apart from its points. */
export interface StrokeStyle {
  tool: InkTool;
  color: InkColor;
  size: number;
  simulatePressure: boolean;
}

/** Values per sample in a flat points array: x, y, pressure. */
const POINT_STRIDE = 3;

/** How much the pressure changes the thickness of the pen: by this share of its size. */
export const PEN_THINNING = 0.62;

const FREEHAND_OPTIONS: Record<InkTool, StrokeOptions> = {
  // Little streamlining: more would round off the corners of small handwriting.
  pen: { thinning: PEN_THINNING, smoothing: 0.5, streamline: 0.35 },
  // A marker tip has a constant width and blunt ends.
  highlighter: {
    thinning: 0,
    smoothing: 0.5,
    streamline: 0.4,
    start: { cap: false },
    end: { cap: false },
  },
};

/**
 * perfect-freehand trims a fixed few units off a stroke's end. Computing the outline at a larger
 * scale makes that trim negligible, so tiny writing done while zoomed in keeps its detail.
 */
const OUTLINE_SCALE = 4;

/** Outline polygon of a stroke, in the same coordinates as `points`. */
export function strokeOutline(points: readonly number[], style: StrokeStyle): Point[] {
  const input: Array<[number, number, number]> = [];
  forEachSample(points, (x, y, pressure) =>
    input.push([x * OUTLINE_SCALE, y * OUTLINE_SCALE, pressure]),
  );
  const outline = getStroke(input, {
    ...FREEHAND_OPTIONS[style.tool],
    size: style.size * OUTLINE_SCALE,
    simulatePressure: style.simulatePressure,
    // Also while drawing: the ink then reaches the pen tip and does not jump on release.
    last: true,
  });
  return outline.map(([x, y]) => ({ x: x / OUTLINE_SCALE, y: y / OUTLINE_SCALE }));
}

/** Builds the stored element from absolute world samples ([x, y, pressure, ...]). */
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
  // The box includes the ink's thickness, not just the path of the pen tip.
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

/** The same stroke with a thicker or thinner line. The path of the pen tip stays where it is. */
export function resizeStroke(stroke: StrokeElement, size: number): StrokeElement {
  const growth = (size - stroke.size) / 2;
  return {
    ...stroke,
    size,
    x: round(stroke.x - growth),
    y: round(stroke.y - growth),
    width: round(stroke.width + 2 * growth),
    height: round(stroke.height + 2 * growth),
    points: stroke.points.map((value, index) =>
      index % POINT_STRIDE === POINT_STRIDE - 1 ? value : round(value + growth),
    ),
  };
}

export function forEachSample(
  points: readonly number[],
  visit: (x: number, y: number, pressure: number) => void,
): void {
  for (let i = 0; i + 2 < points.length; i += POINT_STRIDE) {
    // In range by the loop condition.
    visit(points[i]!, points[i + 1]!, points[i + 2]!);
  }
}

/** Two decimals are finer than a device pixel at maximum zoom and keep saved drafts small. */
function round(value: number): number {
  return Math.round(value * 100) / 100;
}
