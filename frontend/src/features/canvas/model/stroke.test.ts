import { describe, expect, it } from 'vitest';
import { createStrokeElement, strokeOutline, type StrokeStyle } from './stroke';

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
