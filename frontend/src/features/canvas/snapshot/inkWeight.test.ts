import { describe, expect, it } from 'vitest';
import { extraInkPx } from './inkWeight';

/** A letter of the finest pen, 40 units high. */
const letter = { width: 30, height: 40, size: 2.5 };
/** A whole screen at 64% zoom in one picture. */
const SCREEN = 0.76;

const lineWidth = (stroke: typeof letter, scale: number) =>
  stroke.size * 0.8 * scale + extraInkPx(stroke, scale);

describe('extraInkPx', () => {
  it('makes a fine line bolder when a whole screen fits into the picture', () => {
    expect(lineWidth(letter, SCREEN)).toBeGreaterThan(2.5);
    expect(lineWidth(letter, SCREEN)).toBeLessThanOrEqual(3);
  });

  it('leaves large and bold writing as it is', () => {
    expect(extraInkPx(letter, 2)).toBe(0);
    expect(extraInkPx({ ...letter, size: 7 }, SCREEN)).toBe(0);
  });

  it('keeps the loops of small letters open', () => {
    expect(lineWidth({ width: 12, height: 18, size: 2.5 }, 0.8)).toBeLessThan(1.7);
  });

  it('makes a dot visible', () => {
    expect(lineWidth({ width: 2.6, height: 2.7, size: 2.5 }, SCREEN)).toBe(5);
  });
});
