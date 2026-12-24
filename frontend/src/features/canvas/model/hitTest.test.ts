import { describe, expect, it } from 'vitest';
import { blockOf, pageOf, sceneOf, strokeOf } from '../testing/fixtures';
import { elementAtPoint, elementsInLasso, marksAlongPath } from './hitTest';
import { cutStroke } from './stroke';
import type { AnnotationElement, Point } from './types';

const horizontal = strokeOf('line', [
  { x: 0, y: 100 },
  { x: 100, y: 100 },
  { x: 200, y: 100 },
]);
const block = blockOf('block', { x: 50, y: 50, width: 100, height: 100 });
const page = pageOf('page', { x: 0, y: 0, width: 600, height: 800 });
const lockedStroke = { ...strokeOf('locked', [{ x: 10, y: 10 }]), locked: true };

const circled: AnnotationElement = {
  id: 'circle',
  type: 'annotation',
  style: 'circle',
  color: 'ink.ai',
  author: 'ai',
  createdAt: 0,
  x: 0,
  y: 0,
  width: 300,
  height: 200,
};

function box(x: number, y: number, width: number, height: number): Point[] {
  return [
    { x, y },
    { x: x + width, y },
    { x: x + width, y: y + height },
    { x, y: y + height },
  ];
}

describe('marksAlongPath (eraser)', () => {
  it('hits a stroke the eraser crosses between two pointer samples', () => {
    const scene = sceneOf(horizontal);
    expect(marksAlongPath(scene, { x: 50, y: 0 }, { x: 50, y: 300 }, 1)).toEqual(['line']);
  });

  it('hits within the eraser radius and no further', () => {
    const scene = sceneOf(horizontal);
    const at = (y: number) => marksAlongPath(scene, { x: 50, y }, { x: 50, y }, 8);
    expect(at(108)).toEqual(['line']);
    expect(at(110)).toEqual([]);
  });

  it('hits a single dot', () => {
    const scene = sceneOf(strokeOf('dot', [{ x: 5, y: 5 }]));
    expect(marksAlongPath(scene, { x: 9, y: 5 }, { x: 9, y: 5 }, 5)).toEqual(['dot']);
  });

  it('leaves locked elements, blocks and images alone', () => {
    const scene = sceneOf(page, lockedStroke, block);
    expect(marksAlongPath(scene, { x: 0, y: 0 }, { x: 200, y: 200 }, 20)).toEqual([]);
  });

  it('erases an AI circle on its line, not when erasing the work inside it', () => {
    const scene = sceneOf(circled);
    expect(marksAlongPath(scene, { x: 140, y: 100 }, { x: 160, y: 100 }, 8)).toEqual([]);
    expect(marksAlongPath(scene, { x: 150, y: 100 }, { x: 150, y: -60 }, 8)).toEqual(['circle']);
  });
});

describe('elementAtPoint (tap)', () => {
  it('prefers ink over the block beneath it', () => {
    const scene = sceneOf(horizontal, block);
    expect(elementAtPoint(scene, { x: 100, y: 102 }, 6)?.id).toBe('line');
    expect(elementAtPoint(scene, { x: 100, y: 70 }, 6)?.id).toBe('block');
  });

  it('returns nothing on empty paper or a locked page', () => {
    expect(elementAtPoint(sceneOf(page), { x: 300, y: 300 }, 6)).toBeUndefined();
  });
});

describe('elementsInLasso', () => {
  it('selects what is enclosed and skips what is outside or locked', () => {
    const outside = strokeOf('outside', [{ x: 500, y: 500 }]);
    const scene = sceneOf(page, horizontal, block, outside, lockedStroke);
    expect(elementsInLasso(scene, box(-10, -10, 250, 250))).toEqual(['line', 'block']);
  });

  it('needs at least half of a stroke inside the loop', () => {
    const points = Array.from({ length: 11 }, (_, index) => ({ x: index * 10, y: 0 }));
    const scene = sceneOf(strokeOf('s', points));
    expect(elementsInLasso(scene, box(-5, -5, 40, 10))).toEqual([]);
    expect(elementsInLasso(scene, box(-5, -5, 70, 10))).toEqual(['s']);
  });

  it('handles an empty path', () => {
    expect(elementsInLasso(sceneOf(horizontal), [])).toEqual([]);
  });
});

describe('a stroke that is cut off at the edge of the paper', () => {
  const drawn = strokeOf('loop', [
    { x: 50, y: 40 },
    { x: 100, y: -400 },
    { x: 150, y: 40 },
  ]);
  const cut = cutStroke(drawn, { x: 0, y: 0 });
  if (!cut) throw new Error('There is ink on the paper.');
  const moved = { ...cut, y: 600 };
  const scene = sceneOf(moved);

  it('is not erased where its ink would have been', () => {
    const above = { x: 100, y: 400 };
    expect(marksAlongPath(scene, above, above, 20)).toEqual([]);
    const onInk = { x: 51, y: 630 };
    expect(marksAlongPath(scene, onInk, onInk, 5)).toEqual(['loop']);
  });

  it('is selected by a loop around the ink that is there', () => {
    const loop = [
      { x: 20, y: 590 },
      { x: 180, y: 590 },
      { x: 180, y: 680 },
      { x: 20, y: 680 },
    ];
    expect(elementsInLasso(scene, loop)).toEqual(['loop']);
  });
});
