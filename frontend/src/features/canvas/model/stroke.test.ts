import { describe, expect, it } from 'vitest';
import {
  createStrokeElement,
  cutStroke,
  inkOutline,
  resizeStroke,
  strokeOutline,
  type StrokeStyle,
} from './stroke';

const pen: StrokeStyle = { tool: 'pen', color: 'ink.blue', size: 4, simulatePressure: false };

function line(pressure: number): number[] {
  return Array.from({ length: 21 }, (_, index) => [index * 5, 0, pressure]).flat();
}

/** Height of the outline, i.e. the thickness of a horizontal line. */
function thickness(points: number[], style: StrokeStyle): number {
  const ys = strokeOutline(points, style).map((point) => point.y);
  return Math.max(...ys) - Math.min(...ys);
}

describe('createStrokeElement', () => {
  it('stores points relative to a box that includes the ink thickness', () => {
    const stroke = createStrokeElement([100, 50, 0.3, 140, 90, 0.8], pen);
    expect(stroke).toMatchObject({ x: 98, y: 48, width: 44, height: 44 });
    expect(stroke.points).toEqual([2, 2, 0.3, 42, 42, 0.8]);
    expect(stroke).toMatchObject({ type: 'stroke', author: 'user', color: 'ink.blue', size: 4 });
  });

  it('keeps a tap as a visible dot', () => {
    const dot = createStrokeElement([10, 10, 0.5], pen);
    expect(dot).toMatchObject({ x: 8, y: 8, width: 4, height: 4 });
    expect(strokeOutline(dot.points, pen).length).toBeGreaterThan(3);
  });
});

describe('strokeOutline', () => {
  it('gets thicker with pressure', () => {
    const light = thickness(line(0.15), pen);
    const heavy = thickness(line(0.95), pen);
    expect(heavy).toBeGreaterThan(light * 1.8);
  });

  it('gives the highlighter a constant width', () => {
    const highlighter: StrokeStyle = { ...pen, tool: 'highlighter', size: 20 };
    expect(thickness(line(0.1), highlighter)).toBeCloseTo(20, 0);
    expect(thickness(line(1), highlighter)).toBeCloseTo(20, 0);
  });

  it('reaches the pen tip, so ink does not lag behind while drawing', () => {
    const xs = strokeOutline(line(0.5), pen).map((point) => point.x);
    expect(Math.max(...xs)).toBeGreaterThanOrEqual(100);
  });

  it('keeps the shape of tiny writing', () => {
    // A 3-unit tall "v": its bottom must survive although it is smaller than typical smoothing.
    const v = [0, 0, 0.5, 0.75, 1.5, 0.5, 1.5, 3, 0.5, 2.25, 1.5, 0.5, 3, 0, 0.5];
    const ys = strokeOutline(v, { ...pen, size: 0.5 }).map((point) => point.y);
    expect(Math.max(...ys)).toBeGreaterThan(2);
  });
});

describe('cutStroke', () => {
  const CORNER = { x: 0, y: 0 };
  /** Leaves the paper at the top and comes back farther to the right. */
  const loop = createStrokeElement([50, 40, 0.5, 100, -40, 0.5, 150, 40, 0.5], pen);
  const cut = (points: number[], style = pen) =>
    cutStroke(createStrokeElement(points, style), CORNER);
  const inkOf = (stroke: typeof loop) =>
    inkOutline(stroke).map(({ x, y }) => ({ x: stroke.x + x, y: stroke.y + y }));

  it('leaves a stroke alone that stays on the paper, even at its very edge', () => {
    const atEdge = createStrokeElement([2, 2, 1, 80, 2, 1], pen);
    expect(cutStroke(atEdge, CORNER)).toBe(atEdge);
    expect(inkOutline(atEdge)).toEqual(strokeOutline(atEdge.points, atEdge));
  });

  it('ends the ink at the edge and keeps the whole path as one stroke', () => {
    const stroke = cutStroke(loop, CORNER);
    if (!stroke) throw new Error('There is ink on the paper.');
    expect(stroke).toMatchObject({ id: loop.id, y: 0 });
    expect(stroke.points).toHaveLength(loop.points.length);
    expect(stroke.y + (stroke.points[1] ?? 0)).toBeCloseTo(40);
    expect(Math.min(...inkOf(stroke).map(({ y }) => y))).toBe(0);
    // The rest has the same shape as before.
    const lower = (points: { y: number }[]) => points.filter(({ y }) => y > 10).length;
    expect(lower(inkOf(stroke))).toBe(lower(inkOf(loop)));
  });

  it('gives the box the size of the ink that is left', () => {
    const stroke = cut([50, 40, 0.5, 60, -40, 0.5, 900, -40, 0.5]);
    expect(stroke?.x).toBeGreaterThan(45);
    expect((stroke?.width ?? Infinity) + 50).toBeLessThan(70);
  });

  it('cuts a line that only its thickness brings over the edge', () => {
    const marker = cut([40, 3, 0.5, 90, 3, 0.5], { ...pen, tool: 'highlighter', size: 20 });
    if (!marker) throw new Error('There is ink on the paper.');
    expect(marker.y).toBe(0);
    expect(Math.min(...inkOf(marker).map(({ y }) => y))).toBe(0);
  });

  it('keeps nothing of a stroke that is beyond the edges, also when it goes around the corner', () => {
    expect(cut([-40, 20, 0.5, -10, 80, 0.5])).toBeNull();
    expect(cut([50, -30, 0.5, -30, -30, 0.5, -30, 50, 0.5])).toBeNull();
  });

  it('stays cut when the stroke is moved away from the edge or gets thicker', () => {
    const stroke = cutStroke(loop, CORNER);
    if (!stroke) throw new Error('There is ink on the paper.');
    const moved = { ...stroke, y: 300 };
    expect(Math.min(...inkOf(moved).map(({ y }) => y))).toBe(300);
    const thicker = cutStroke(resizeStroke(stroke, 12), CORNER);
    expect(thicker?.y).toBe(0);
  });
});
