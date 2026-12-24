import { describe, expect, it } from 'vitest';
import { inkWidth, isCanvasElement } from '@/features/canvas';
import { Hand } from './Hand';
import type { PenLine } from './line';
import { toStrokes } from './toStrokes';

const INK = { color: 'ink.blue', size: 2, letterHeight: 20 };
const STEM: PenLine = {
  points: [
    { x: 10, y: 10 },
    { x: 10, y: 40 },
  ],
};

function averagePressure(line: PenLine): number {
  const pressures = toStrokes([line], INK, new Hand('x')).flatMap(({ points }) =>
    points.filter((_, index) => index % 3 === 2),
  );
  return pressures.reduce((sum, value) => sum + value, 0) / pressures.length;
}

describe('toStrokes', () => {
  it('makes ordinary pen strokes in the color and size of the user', () => {
    const [stroke] = toStrokes([STEM], INK, new Hand('x'));
    expect(stroke).toMatchObject({
      type: 'stroke',
      tool: 'pen',
      color: 'ink.blue',
      size: 2,
      simulatePressure: false,
      // The box includes the thickness of the ink.
      x: 9,
      y: 9,
      width: 2,
      height: 32,
    });
    expect(stroke?.points.slice(0, 2)).toEqual([1, 1]);
  });

  it('draws lines as thick as it is told to with the pressure', () => {
    const large = { ...INK, letterHeight: 100 };
    const widthAt = (pressure: number) =>
      inkWidth(toStrokes([STEM], { ...large, pressure }, new Hand('x'))[0]!);
    expect(widthAt(0.8) / widthAt(0.2)).toBeGreaterThan(1.7);
  });

  it('keeps small letters legible, whatever the pen', () => {
    for (const size of [4, 7, 30]) {
      const ink = { ...INK, size, letterHeight: 20, pressure: 0.9 };
      const [stroke] = toStrokes([STEM], ink, new Hand('x'));
      expect(inkWidth(stroke!)).toBeLessThan(0.25 * ink.letterHeight);
      expect(isCanvasElement(stroke)).toBe(true);
    }
  });

  it('gives every stroke an id of its own', () => {
    const strokes = [
      ...toStrokes([STEM, STEM], INK, new Hand('x')),
      ...toStrokes([STEM], INK, new Hand('x')),
    ];
    expect(new Set(strokes.map(({ id }) => id)).size).toBe(3);
  });

  it('presses harder for bold text and on the way down', () => {
    const upwards = { points: STEM.points.toReversed() };
    expect(averagePressure({ ...STEM, firm: true })).toBeGreaterThan(averagePressure(STEM));
    expect(averagePressure(STEM)).toBeGreaterThan(averagePressure(upwards));
  });
});
