import { beforeEach, describe, expect, it } from 'vitest';
import { AddElementsCommand } from '../commands/AddElementsCommand';
import { createSceneStore, type SceneStore } from '../state/sceneStore';
import { createViewStore, type ViewStore } from '../state/viewStore';
import { sceneOf, strokeOf, textOf } from '../testing/fixtures';
import { editText, finishText, startText, typeText } from './textEditing';

const stroke = strokeOf('stroke', [{ x: 0, y: 0 }]);
const later = strokeOf('later', [{ x: 50, y: 50 }]);
const base = textOf('base', 'Base');
const original = sceneOf(base, stroke);

let store: SceneStore;
let view: ViewStore;

beforeEach(() => {
  store = createSceneStore(original);
  view = createViewStore({ x: 0, y: 0, zoom: 1 });
});

const texts = () =>
  Object.values(store.getState().scene.elements).flatMap((element) =>
    element.type === 'text' ? [element.text] : [],
  );

/** What the field contains after each key. */
function type(...inputs: string[]): void {
  for (const input of inputs) typeText(store, view, input, { width: 100, height: 28 });
}

describe('typing a new text', () => {
  beforeEach(() => startText(store, view, { x: 400, y: 400 }, { color: 'ink.blue', size: 20 }));

  it('is part of the scene from the first letter on', () => {
    expect(store.getState().scene).toBe(original);
    type('O', 'Ou', 'Outline');
    expect(texts()).toEqual(['Base', 'Outline']);
  });

  it('is one step to undo and redo, however much was typed', () => {
    type('O', 'Ou', 'Outline');
    finishText(store, view);
    store.getState().undo();
    expect(store.getState().scene).toEqual(original);
    expect(store.getState().canUndo).toBe(false);
    store.getState().redo();
    expect(texts()).toEqual(['Base', 'Outline']);
  });

  it.each([{ typed: ['  \n '] }, { typed: ['O', ''] }, { typed: ['O', '  '] }])(
    'leaves nothing behind after $typed',
    ({ typed }) => {
      type(...typed);
      expect(store.getState().scene).toEqual(original);
      finishText(store, view);
      expect(store.getState().scene).toEqual(original);
      expect(store.getState().canUndo).toBe(false);
    },
  );

  it('keeps the way back to an undone step until something is typed', () => {
    store.getState().execute(new AddElementsCommand([later]));
    store.getState().undo();
    type(' ');
    finishText(store, view);
    expect(store.getState().canRedo).toBe(true);
  });

  it('goes on after an undo in the middle of it', () => {
    type('Out');
    store.getState().undo();
    type('New');
    expect(texts()).toEqual(['Base', 'New']);
    store.getState().undo();
    expect(store.getState().scene).toEqual(original);
  });

  it('keeps what else changes in the meantime, and undoes everything in turn', () => {
    type('Out');
    store.getState().execute(new AddElementsCommand([later]));
    type('Outline');
    expect(texts()).toEqual(['Base', 'Outline']);
    store.getState().undo();
    expect(texts()).toEqual(['Base', 'Out']);
    store.getState().undo();
    expect(store.getState().scene.elements).not.toHaveProperty('later');
    store.getState().undo();
    expect(store.getState().scene).toEqual(original);
  });
});

describe('editing a text', () => {
  beforeEach(() => editText(view, base));

  it('changes it while typing and restores it with one undo', () => {
    type('Base p', 'Base plus');
    expect(texts()).toEqual(['Base plus']);
    finishText(store, view);
    store.getState().undo();
    expect(store.getState().scene).toEqual(original);
  });

  it('removes it once it is empty, and puts it back in its place when typing goes on', () => {
    type('B', '');
    expect(texts()).toEqual([]);
    type('Better');
    expect(store.getState().scene.order).toEqual(original.order);
    type('');
    finishText(store, view);
    expect(texts()).toEqual([]);
    store.getState().undo();
    expect(store.getState().scene).toEqual(original);
  });

  it('is no step at all when the text ends up as it was', () => {
    type('Base!', 'Base');
    finishText(store, view);
    expect(store.getState().scene).toEqual(original);
    expect(store.getState().canUndo).toBe(false);
  });

  it('does not store blank space at the end', () => {
    type('Base plus  \n');
    expect(texts()).toEqual(['Base plus']);
  });
});
