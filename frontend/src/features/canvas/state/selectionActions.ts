/** What the user can do with the selection, shared by the keyboard and the toolbars. */
import { AddElementsCommand } from '../commands/AddElementsCommand';
import { RemoveElementsCommand } from '../commands/RemoveElementsCommand';
import { copyElements, pickElements, sceneElements } from '../model/elements';
import type { SceneStore } from './sceneStore';
import { useToolStore } from './toolStore';

/** Copies land slightly beside the original, so it is visible that something happened. */
const DUPLICATE_OFFSET = { x: 24, y: 24 };

export function deleteSelection(store: SceneStore): void {
  const { scene, selection, execute } = store.getState();
  if (selection.length > 0) execute(RemoveElementsCommand.fromScene(scene, selection, 'Delete'));
}

export function duplicateSelection(store: SceneStore): void {
  const { scene, selection, execute, setSelection } = store.getState();
  if (selection.length === 0) return;
  const copies = copyElements(pickElements(scene, selection), DUPLICATE_OFFSET);
  execute(new AddElementsCommand(copies, 'Duplicate'));
  setSelection(copies.map((copy) => copy.id));
}

/** Selects everything that is not locked and switches to the lasso, which can move it. */
export function selectAll(store: SceneStore): void {
  const { scene, setSelection } = store.getState();
  useToolStore.getState().setTool('lasso');
  setSelection(
    sceneElements(scene)
      .filter((element) => !element.locked)
      .map((element) => element.id),
  );
}
