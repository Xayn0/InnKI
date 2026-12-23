import { describe, expect, it } from 'vitest';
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
