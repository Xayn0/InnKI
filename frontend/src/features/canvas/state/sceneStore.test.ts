import { describe, expect, it } from 'vitest';
import { AddElementsCommand } from '../commands/AddElementsCommand';
import { BatchCommand } from '../commands/BatchCommand';
import { RemoveElementsCommand } from '../commands/RemoveElementsCommand';
import { SetPaperCommand } from '../commands/SetPaperCommand';
import { UpdateElementsCommand } from '../commands/UpdateElementsCommand';
import { moveElement } from '../model/elements';
import { createEmptyScene } from '../model/types';
import { blockOf, sceneOf, strokeOf } from '../testing/fixtures';
import { createSceneStore } from './sceneStore';

const unit = { x: 0, y: 0, width: 10, height: 10 };
const a = blockOf('a', unit);
const b = blockOf('b', unit);
const c = blockOf('c', unit);
const d = blockOf('d', unit);

describe('undo history', () => {
  it('adds, undoes and redoes', () => {
    const store = createSceneStore(createEmptyScene());
    expect(store.getState().canUndo).toBe(false);

    store.getState().execute(new AddElementsCommand([a]));
    expect(store.getState().scene.order).toEqual(['a']);
    expect(store.getState()).toMatchObject({ canUndo: true, canRedo: false });

    store.getState().undo();
    expect(store.getState().scene).toEqual(createEmptyScene());
    expect(store.getState()).toMatchObject({ canUndo: false, canRedo: true });

    store.getState().redo();
    expect(store.getState().scene).toEqual(sceneOf(a));
  });

  it('forgets undone steps once something new happens', () => {
    const store = createSceneStore(createEmptyScene());
    store.getState().execute(new AddElementsCommand([a]));
    store.getState().undo();
    store.getState().execute(new AddElementsCommand([b]));
    expect(store.getState().canRedo).toBe(false);
    store.getState().redo();
    expect(store.getState().scene.order).toEqual(['b']);
  });

  it('ignores undo and redo when there is nothing to do', () => {
    const store = createSceneStore(sceneOf(a));
    store.getState().undo();
    store.getState().redo();
    expect(store.getState().scene).toEqual(sceneOf(a));
  });

  it('changes the paper as an undoable step', () => {
    const store = createSceneStore(sceneOf(a));
    store.getState().execute(SetPaperCommand.fromScene(store.getState().scene, 'grid'));
    expect(store.getState().scene.paper).toBe('grid');
    store.getState().undo();
    expect(store.getState().scene.paper).toBe('dots');
  });
});

describe('commands', () => {
  it('never mutate the scene they are given', () => {
    const scene = sceneOf(a, b);
    const before = structuredClone(scene);
    const commands = [
      new AddElementsCommand([c]),
      RemoveElementsCommand.fromScene(scene, ['a']),
      UpdateElementsCommand.fromScene(scene, [moveElement(a, { x: 5, y: 5 })]),
    ];
    for (const command of commands) command.revert(command.apply(scene));
    expect(scene).toEqual(before);
  });

  it('restore removed elements to their place in the paint order', () => {
    const scene = sceneOf(a, b, c, d);
    const remove = RemoveElementsCommand.fromScene(scene, ['a', 'c', 'd']);
    const without = remove.apply(scene);
    expect(without).toEqual(sceneOf(b));
    expect(remove.revert(without)).toEqual(scene);
  });

  it('restore the paint order when a batch removes elements one by one', () => {
    const scene = sceneOf(a, b, c, d);
    for (const ids of [
      ['a', 'b'],
      ['b', 'a'],
      ['d', 'b', 'c'],
    ]) {
      const removals = ids.map((id) => RemoveElementsCommand.fromScene(scene, [id]));
      const batch = new BatchCommand(removals, 'Accept all');
      expect(batch.revert(batch.apply(scene))).toEqual(scene);
    }
  });

  it('keep elements added later when a removal is undone', () => {
    const scene = sceneOf(a, b);
    const remove = RemoveElementsCommand.fromScene(scene, ['b']);
    const later = new AddElementsCommand([c]).apply(remove.apply(scene));
    expect(remove.revert(later).order).toEqual(['a', 'b', 'c']);
  });

  it('update elements in place and restore the previous version', () => {
    const scene = sceneOf(a, b);
    const moved = moveElement(a, { x: 30, y: -4 });
    const update = UpdateElementsCommand.fromScene(scene, [moved, d]);
    const updated = update.apply(scene);
    expect(updated).toEqual(sceneOf(moved, b));
    expect(update.revert(updated)).toEqual(scene);
  });

  it('run a batch as a single undo step', () => {
    const store = createSceneStore(sceneOf(a));
    const { scene } = store.getState();
    store
      .getState()
      .execute(
        new BatchCommand(
          [new AddElementsCommand([b]), RemoveElementsCommand.fromScene(scene, ['a'])],
          'Replace',
        ),
      );
    expect(store.getState().scene.order).toEqual(['b']);
    store.getState().undo();
    expect(store.getState().scene).toEqual(sceneOf(a));
  });
});

describe('selection', () => {
  it('drops elements that a command or an undo removes', () => {
    const store = createSceneStore(sceneOf(a, b));
    store.getState().setSelection(['a', 'b']);
    store.getState().execute(RemoveElementsCommand.fromScene(store.getState().scene, ['a']));
    expect(store.getState().selection).toEqual(['b']);

    store.getState().execute(new AddElementsCommand([c]));
    store.getState().setSelection(['b', 'c']);
    store.getState().undo();
    expect(store.getState().selection).toEqual(['b']);
  });

  it('ignores ids that do not exist', () => {
    const store = createSceneStore(sceneOf(a));
    store.getState().setSelection(['a', 'ghost']);
    expect(store.getState().selection).toEqual(['a']);
  });

  it('survives unrelated changes with the same identity, so nothing re-renders', () => {
    const store = createSceneStore(sceneOf(a));
    store.getState().setSelection(['a']);
    const { selection } = store.getState();
    store.getState().execute(new AddElementsCommand([strokeOf('s', [{ x: 0, y: 0 }])]));
    expect(store.getState().selection).toBe(selection);
  });
});

describe('paperCorner', () => {
  it('stays where it was when the document was opened', () => {
    const store = createSceneStore(sceneOf(blockOf('a', { x: -200, y: 0, width: 40, height: 40 })));
    const { paperCorner, execute, undo } = store.getState();
    expect(paperCorner).toEqual({ x: -232, y: 0 });
    execute(RemoveElementsCommand.fromScene(store.getState().scene, ['a']));
    expect(store.getState().paperCorner).toBe(paperCorner);
    undo();
    expect(store.getState().paperCorner).toBe(paperCorner);
  });
});
