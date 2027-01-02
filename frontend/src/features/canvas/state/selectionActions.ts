import {
  AddElementsCommand,
  type Command,
  RemoveElementsCommand,
  UpdateElementsCommand,
} from '../commands/commands';
import { copyElements, moveElement, pickElements, sceneElements } from '../model/elements';
import { rectCenter, rectUnion } from '../model/geometry';
import { moveOntoPaper, stopAtEdge } from '../model/paper';
import { canScaleElements, clampScaleToPaper, scaleElement, scaledRect } from '../model/scale';
import type { ElementId, Point } from '../model/types';
import type { SceneStore } from './sceneStore';
import { useToolStore } from './toolStore';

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

export interface Nudge {
  step: Command | null;
  selection: ElementId[];
}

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

export function resizeSelection(store: SceneStore, factor: number, last: Nudge | null): Nudge {
  const { scene, selection, paperCorner, revise } = store.getState();
  const elements = pickElements(scene, selection);
  const origin = rectUnion(elements);
  if (!origin || !canScaleElements(elements)) return last ?? { step: null, selection };
  const anchor = rectCenter(origin);
  const scale = clampScaleToPaper(origin, anchor, factor, null);
  if (Math.abs(scale - 1) < 1e-3) return last ?? { step: null, selection };
  const destination = moveOntoPaper(scaledRect(origin, anchor, scale), paperCorner);
  const resized = elements.map((element) => scaleElement(element, origin, destination, scale));
  const step = revise(last?.selection === selection ? last.step : null, (before) =>
    UpdateElementsCommand.fromScene(before, resized, 'Resize'),
  );
  return { step, selection };
}

export function selectAll(store: SceneStore): void {
  const { scene, setSelection } = store.getState();
  useToolStore.getState().setTool('lasso');
  setSelection(
    sceneElements(scene)
      .filter((element) => !element.locked)
      .map((element) => element.id),
  );
}
