/** What the user can do with the selection, shared by the keyboard and the toolbars. */
import { AddElementsCommand } from '../commands/AddElementsCommand';
import type { Command } from '../commands/Command';
import { RemoveElementsCommand } from '../commands/RemoveElementsCommand';
import { UpdateElementsCommand } from '../commands/UpdateElementsCommand';
import { copyElements, moveElement, pickElements, sceneElements } from '../model/elements';
import { stopAtEdge } from '../model/paper';
import type { ElementId, Point } from '../model/types';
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

/** A move with the arrow keys that the next key press may continue. */
export interface Nudge {
  step: Command | null;
  selection: ElementId[];
}

/**
 * Moves the selection a little, but not off the paper. With the previous result as `last`, it is all
 * one undo step.
 */
export function nudgeSelection(store: SceneStore, offset: Point, last: Nudge | null): Nudge {
  const { scene, selection, paperCorner, revise } = store.getState();
  const elements = pickElements(scene, selection);
  const possible = stopAtEdge(elements, offset, paperCorner);
  if (possible.x === 0 && possible.y === 0) return last ?? { step: null, selection };
  const moved = elements.map((element) => moveElement(element, possible));
  const step = revise(last?.selection === selection ? last.step : null, (before) =>
    UpdateElementsCommand.fromScene(before, moved, 'Move'),
  );
  return { step, selection };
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
