import { describe, expect, it } from 'vitest';
import { rectContainsRect, type CanvasElement, type Rect } from '@/features/canvas';
import { block, page, rect, sceneOf, stroke } from '../testing/fixtures';
import { legibleSide } from './planImages';
import { planNotePictures } from './planNotePictures';

/** One line of handwriting: ten letters, 30 high. */
function line(y: number, createdAt = 0): CanvasElement[] {
  return Array.from({ length: 10 }, (_, letter) => ({
    ...stroke(`${y}-${letter}`, rect(40 + letter * 28, y, 22, 30)),
    createdAt,
  }));
}

const boundsOfLine = (y: number) => rect(40, y, 274, 30);
const shows = (areas: readonly Rect[], bounds: Rect) =>
  areas.some((area) => rectContainsRect(area, bounds));

describe('planNotePictures', () => {
  it('shows a short draft completely', () => {
    const { areas, isComplete } = planNotePictures(sceneOf(...line(100), ...line(200)), null, 1);
    expect(areas).toHaveLength(1);
    expect(shows(areas, boundsOfLine(100)) && shows(areas, boundsOfLine(200))).toBe(true);
    expect(isComplete).toBe(true);
  });

  it('needs no picture for what goes along as text', () => {
    const typed = sceneOf(block('b', rect(0, 0, 300, 100)));
    expect(planNotePictures(typed, null, 3)).toEqual({ areas: [], isComplete: true });
  });

  it('shows the start of a long draft, and where something was added last', () => {
    // Every line is a picture of its own, and the user went back to the seventh one.
    const distance = 2 * legibleSide(sceneOf(...line(0)));
    const lines = Array.from({ length: 12 }, (_, index) =>
      line(index * distance, index === 6 ? 99 : index),
    );
    const { areas, isComplete } = planNotePictures(sceneOf(...lines.flat()), null, 3);
    expect(areas).toHaveLength(3);
    expect(isComplete).toBe(false);
    const shown = lines.flatMap((_, index) =>
      shows(areas, boundsOfLine(index * distance)) ? [index] : [],
    );
    expect(shown).toEqual([0, 1, 6]);
  });

  it('keeps letters legible', () => {
    const lines = Array.from({ length: 200 }, (_, index) => line(index * 60)).flat();
    const { areas } = planNotePictures(sceneOf(...lines), null, 3);
    const side = legibleSide(sceneOf(...lines));
    for (const { width, height } of areas) {
      expect(Math.max(width, height)).toBeLessThan(side * 1.5);
    }
  });

  it('begins a PDF at the page that the user saw last', () => {
    const pages = Array.from({ length: 9 }, (_, index) =>
      page(`p${index}`, rect(0, index * 1100, 800, 1000)),
    );
    const { areas, isComplete } = planNotePictures(sceneOf(...pages), rect(0, 5500, 800, 1000), 3);
    expect(areas).toHaveLength(3);
    expect(shows(areas.slice(0, 1), rect(0, 5500, 800, 1000))).toBe(true);
    for (const { y } of areas) expect(Math.abs(y - 5500)).toBeLessThan(2300);
    expect(isComplete).toBe(false);
  });
});
