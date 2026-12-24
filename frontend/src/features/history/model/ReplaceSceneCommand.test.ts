import { describe, expect, it } from 'vitest';
import { createEmptyScene, createSceneStore, type TextElement } from '@/features/canvas';
import { ReplaceSceneCommand } from './ReplaceSceneCommand';

const TEXT: TextElement = {
  id: 't1',
  type: 'text',
  author: 'user',
  createdAt: 0,
  x: 0,
  y: 0,
  width: 80,
  height: 24,
  text: 'Hello',
  fontSize: 16,
  color: 'ink.default',
};

describe('ReplaceSceneCommand', () => {
  it('replaces the scene and reverts back to the previous state in one undo step', () => {
    const before = { ...createEmptyScene('dots'), elements: { t1: TEXT }, order: ['t1'] };
    const after = createEmptyScene('grid');
    const store = createSceneStore(before);

    store.getState().execute(new ReplaceSceneCommand(before, after));
    expect(store.getState().scene).toBe(after);
    expect(store.getState().canUndo).toBe(true);

    store.getState().undo();
    expect(store.getState().scene).toBe(before);
    expect(store.getState().canRedo).toBe(true);

    store.getState().redo();
    expect(store.getState().scene).toBe(after);
  });
});
