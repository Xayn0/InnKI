import { describe, expect, it } from 'vitest';
import { pageOf, sceneOf, strokeInRect } from '../testing/fixtures';
import { copySelection, readElements } from './clipboard';
import { createSceneStore } from './sceneStore';

const RECT = { x: 0, y: 0, width: 40, height: 20 };
const stroke = strokeInRect('stroke', RECT);

const clipboardWith = (data: string) => ({ getData: () => data });

describe('readElements', () => {
  it('returns what was copied from a canvas', () => {
    const store = createSceneStore(sceneOf(stroke));
    store.getState().setSelection(['stroke']);
    let copied = '';
    copySelection(store, { setData: (_format, data) => (copied = data) });
    expect(readElements(clipboardWith(copied))).toEqual([stroke]);
  });

  it('drops invalid elements written by another web page and keeps the valid ones', () => {
    const forged = { ...stroke, type: 'text', text: 5, fontSize: 16 };
    const json = JSON.stringify([forged, null, stroke]);
    expect(readElements(clipboardWith(json))).toEqual([stroke]);
  });

  it('drops locked elements, which could not be removed again', () => {
    expect(readElements(clipboardWith(JSON.stringify([pageOf('page', RECT)])))).toEqual([]);
  });

  it.each(['', 'not JSON', '{}', 'null'])('ignores %j', (data) => {
    expect(readElements(clipboardWith(data))).toEqual([]);
  });
});
