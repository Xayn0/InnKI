import { expect, it } from 'vitest';
import type { StrokeElement } from '@/features/canvas';
import { WrittenPage } from '../testing/WrittenPage';
import { letterSlant } from './writingSlant';

/** The same writing, pushed to the right by `amount` for each unit of height. */
function lean(strokes: readonly StrokeElement[], amount: number): StrokeElement[] {
  return strokes.map((stroke) => ({
    ...stroke,
    points: stroke.points.map((value, index) =>
      index % 3 === 0 ? value - amount * stroke.points[index + 1]! : value,
    ),
  }));
}

it.each([20, 150])('measures how far letters %s high lean', async (letter) => {
  const strokes = await new WrittenPage().write(
    ['Let $n$ be odd', '$n = 2k + 1$'],
    { x: 0, y: 0 },
    letter,
  );
  const [left, usual, right] = [-0.2, 0, 0.2].map((amount) =>
    letterSlant(lean(strokes, amount), letter)!,
  );
  expect(usual).toBeGreaterThan(0.03);
  expect(usual).toBeLessThan(0.17);
  expect(right! - usual!).toBeGreaterThan(0.1);
  expect(usual! - left!).toBeGreaterThan(0.1);
});

it('is unknown without upright lines', () => {
  expect(letterSlant([], 20)).toBeNull();
  const page = new WrittenPage();
  expect(letterSlant([page.draw({ x: 0, y: 0 }, { x: 200, y: 4 })], 20)).toBeNull();
});
