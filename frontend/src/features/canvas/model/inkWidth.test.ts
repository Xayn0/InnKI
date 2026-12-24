import { describe, expect, it } from 'vitest';
import { inkWidth, pressureFor } from './inkWidth';
import { createStrokeElement } from './stroke';
import type { Point } from './types';

const PEN = { tool: 'pen', color: 'ink.default', size: 4, simulatePressure: false } as const;

/** A line, and a loop that crosses itself. */
const PATHS: Array<[string, (share: number) => Point]> = [
  ['a line', (share) => ({ x: 100 * share, y: 10 })],
  [
    'a loop',
    (share) => ({ x: 30 * Math.cos(8 * share) + 60 * share, y: 30 * Math.sin(8 * share) }),
  ],
];

function drawn(path: (share: number) => Point, pressure: number, steps = 60) {
  const points = Array.from({ length: steps + 1 }, (_, index) => path(index / steps));
  return points.flatMap(({ x, y }) => [x, y, pressure]);
}

describe('inkWidth', () => {
  it.each(PATHS)('grows with the pressure of the pen along %s', (_, path) => {
    for (const [pressure, width] of [
      [0.2, 2.5],
      [0.5, 4],
      [0.9, 6],
    ] as const) {
      const measured = inkWidth(createStrokeElement(drawn(path, pressure), PEN));
      expect(Math.abs(measured / width - 1)).toBeLessThan(0.1);
    }
  });

  it('is that of the painted line for a mouse, which draws thinner when it is fast', () => {
    const mouse = { ...PEN, simulatePressure: true };
    const [, line] = PATHS[0]!;
    const slow = inkWidth(createStrokeElement(drawn(line, 0.5, 200), mouse));
    const fast = inkWidth(createStrokeElement(drawn(line, 0.5, 12), mouse));
    expect(fast).toBeLessThan(0.7 * slow);
  });
});

it('pressureFor finds the pressure for a width, as far as the pen can draw it', () => {
  const [, line] = PATHS[0]!;
  const pressure = pressureFor(5, 4);
  expect(inkWidth(createStrokeElement(drawn(line, pressure), PEN))).toBeCloseTo(5, 0);
  expect(pressureFor(0.1, 4)).toBe(0);
  expect(pressureFor(40, 4)).toBe(1);
});
