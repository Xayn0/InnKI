import { describe, expect, it } from 'vitest';
import type { PreviewItem } from '../api';
import { moveElement } from '../model/elements';
import { rectContainsRect } from '../model/geometry';
import type { SceneData } from '../model/types';
import { IDLE } from '../state/viewStore';
import { sceneOf, strokeInRect } from '../testing/fixtures';
import { changedArea, exposedStrips } from './damage';
import { buildDisplayList } from './displayList';

const size = { width: 1000, height: 600 };
const a = strokeInRect('a', { x: 100, y: 100, width: 40, height: 20 });
const b = strokeInRect('b', { x: 400, y: 300, width: 40, height: 20 });

function show(scene: SceneData, selection: string[] = [], preview: PreviewItem[] = []) {
  return buildDisplayList(
    { scene, selection, preview },
    { camera: { x: 0, y: 0, zoom: 1 }, viewport: size, interaction: IDLE },
  );
}

describe('exposedStrips', () => {
  it('returns nothing when nothing moved', () => {
    expect(exposedStrips({ x: 0, y: 0 }, size)).toEqual([]);
  });

  it('exposes the edges the content moved away from', () => {
    expect(exposedStrips({ x: 30, y: -10 }, size)).toEqual([
      { x: 0, y: 0, width: 30, height: 600 },
      { x: 0, y: 590, width: 1000, height: 10 },
    ]);
    expect(exposedStrips({ x: -30, y: 0 }, size)).toEqual([
      { x: 970, y: 0, width: 30, height: 600 },
    ]);
  });

  it('exposes everything after a jump farther than the canvas', () => {
    expect(exposedStrips({ x: 0, y: -900 }, size)).toEqual([{ x: 0, y: 0, ...size }]);
  });
});

describe('changedArea', () => {
  it('is empty when the same elements are shown again', () => {
    expect(changedArea(show(sceneOf(a, b)), show(sceneOf(a, b)))).toBeNull();
  });

  it('covers only a new stroke, not the rest of the page', () => {
    const area = changedArea(show(sceneOf(a)), show(sceneOf(a, b)));
    expect(area && rectContainsRect(area, b)).toBe(true);
    expect(area && area.x > a.x + a.width).toBe(true);
  });

  it('covers where a moved element was and where it is now', () => {
    const moved = moveElement(b, { x: 200, y: 0 });
    const area = changedArea(show(sceneOf(a, b)), show(sceneOf(a, moved)));
    expect(area && rectContainsRect(area, b) && rectContainsRect(area, moved)).toBe(true);
  });

  it('notices removal, selection and fading', () => {
    const all = show(sceneOf(a, b));
    const faded = [{ proposalId: 'p', elements: [], replacesIds: ['b'] }];
    for (const next of [
      show(sceneOf(a)),
      show(sceneOf(a, b), ['b']),
      show(sceneOf(a, b), [], faded),
    ]) {
      const area = changedArea(all, next);
      expect(area && rectContainsRect(area, b)).toBe(true);
    }
  });
});
