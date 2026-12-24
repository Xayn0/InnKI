import { describe, expect, it } from 'vitest';
import { sceneOf, strokeOf, textOf } from '../testing/fixtures';
import { createSceneStore } from './sceneStore';
import { nudgeSelection } from './selectionActions';

const a = strokeOf('a', [{ x: 0, y: 0 }]);
const b = textOf('b', 'n is even', { x: 100, y: 100 });
const RIGHT = { x: 10, y: 0 };

describe('nudgeSelection', () => {
  it('turns a series of key presses into one undo step', () => {
    const store = createSceneStore(sceneOf(a, b));
    store.getState().setSelection(['b']);
    let last = nudgeSelection(store, RIGHT, null);
    last = nudgeSelection(store, RIGHT, last);
    nudgeSelection(store, { x: 0, y: -10 }, last);
    expect(store.getState().scene.elements.b).toMatchObject({ x: 120, y: 90 });

    store.getState().undo();
    expect(store.getState().scene).toEqual(sceneOf(a, b));
    expect(store.getState().canUndo).toBe(false);
  });

  it('starts a new step for another selection', () => {
    const store = createSceneStore(sceneOf(a, b));
    store.getState().setSelection(['a']);
    const last = nudgeSelection(store, RIGHT, null);
    store.getState().setSelection(['b']);
    nudgeSelection(store, RIGHT, last);
    store.getState().undo();
    expect(store.getState().scene.elements.b).toEqual(b);
    expect(store.getState().scene.elements.a?.x).toBe(a.x + 10);
  });

  it('stops at the edge of the paper, keeps the arrangement and stays one step', () => {
    const c = textOf('c', 'left', { x: 30, y: 200 });
    const store = createSceneStore(sceneOf(b, c));
    store.getState().setSelection(['b', 'c']);
    const first = nudgeSelection(store, { x: -50, y: 0 }, null);
    nudgeSelection(store, { x: -50, y: 0 }, first);
    const { elements } = store.getState().scene;
    expect(elements.c).toMatchObject({ x: 0, y: 200 });
    expect(elements.b).toMatchObject({ x: 70, y: 100 });

    store.getState().undo();
    expect(store.getState().scene).toEqual(sceneOf(b, c));
    expect(store.getState().canUndo).toBe(false);
  });
});
