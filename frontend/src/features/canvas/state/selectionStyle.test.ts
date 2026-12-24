import { describe, expect, it } from 'vitest';
import type { CanvasElement } from '../model/types';
import { blockOf, sceneOf, strokeOf, textOf } from '../testing/fixtures';
import { createSceneStore } from './sceneStore';
import { selectionStyle, styleSelection } from './selectionStyle';

const LINE = [
  { x: 10, y: 10 },
  { x: 30, y: 10 },
];
const LINE_INSIDE = LINE.map(({ x, y }) => ({ x: x + 50, y: y + 50 }));
const pen = strokeOf('pen', LINE, { size: 4 });
const highlight = strokeOf('highlight', LINE, {
  tool: 'highlighter',
  color: 'ink.highlight-yellow',
  size: 20,
});
const text = textOf('text', 'n is even');
const block = blockOf('block', { x: 0, y: 0, width: 10, height: 10 });

function select(...elements: CanvasElement[]) {
  const store = createSceneStore(sceneOf(pen, highlight, text, block));
  store.getState().setSelection(elements.map(({ id }) => id));
  return store;
}

describe('selectionStyle', () => {
  it('describes what is selected', () => {
    expect(selectionStyle(select(highlight).getState())).toEqual({
      tool: 'highlighter',
      color: 'ink.highlight-yellow',
      size: 20,
    });
  });

  it('gives only what a mixture has in common', () => {
    const style = selectionStyle(select(pen, text).getState());
    expect(style).toEqual({ tool: 'pen', color: 'ink.default', size: undefined });
  });

  it('is null when nothing selected has a color to choose', () => {
    expect(selectionStyle(select().getState())).toBeNull();
    expect(selectionStyle(select(block).getState())).toBeNull();
  });
});

describe('styleSelection', () => {
  it('recolors ink and text as one step and keeps the selection', () => {
    const store = select(pen, text, highlight, block);
    const before = store.getState().scene;
    styleSelection(store, 'pen', { color: 'ink.red' });

    const { scene, selection, undo } = store.getState();
    expect(scene.elements.pen).toMatchObject({ color: 'ink.red', size: 4 });
    expect(scene.elements.text).toMatchObject({ color: 'ink.red', fontSize: 20 });
    expect(scene.elements.highlight).toBe(highlight);
    expect(selection).toHaveLength(4);
    undo();
    expect(store.getState().scene).toEqual(before);
  });

  it('makes everything large in its own terms, around the same middle', () => {
    const inside = strokeOf('highlight', LINE_INSIDE, {
      tool: 'highlighter',
      color: 'ink.highlight-yellow',
      size: 20,
    });
    const store = createSceneStore(sceneOf(pen, text, inside));
    store.getState().setSelection(['pen', 'text', 'highlight']);
    styleSelection(store, 'pen', { size: 7 });

    const { elements } = store.getState().scene;
    expect(elements.text).toMatchObject({ fontSize: 28 });
    expect(elements.highlight).toMatchObject({ size: 32, height: 32 });
    expect(elements.pen).toEqual(strokeOfSize(7));
  });

  it('does not let thicker ink reach over the edge of the paper', () => {
    const store = select(highlight);
    styleSelection(store, 'highlighter', { size: 32 });
    const { x, y } = store.getState().scene.elements.highlight ?? {};
    expect(y).toBe(0);
    expect(x).toBeGreaterThanOrEqual(0);
  });

  it('is no step when nothing changes', () => {
    const store = select(pen);
    styleSelection(store, 'pen', { color: 'ink.default' });
    expect(store.getState().canUndo).toBe(false);
  });
});

function strokeOfSize(size: number) {
  return { ...strokeOf('pen', LINE, { size }), createdAt: pen.createdAt };
}
