import { createStore, type StoreApi } from 'zustand';
import { shallow } from 'zustand/shallow';
import type { PreviewItem } from '../api';
import type { Command } from '../commands/commands';
import { rectUnion } from '../model/geometry';
import { contentBounds, findPaperCorner, sceneBounds, type Paper } from '../model/paper';
import type { ElementId, Point, SceneData } from '../model/types';

export interface SceneState {
  scene: SceneData;

  readonly paperCorner: Point | null;
  selection: ElementId[];

  preview: PreviewItem[];
  canUndo: boolean;
  canRedo: boolean;
  execute(command: Command): void;

  revise(last: Command | null, build: (before: SceneData) => Command | null): Command | null;
  undo(): void;
  redo(): void;
  setSelection(ids: ElementId[]): void;
  setPreview(items: PreviewItem[]): void;
}

export type SceneStore = StoreApi<SceneState>;

export function paperOf({ scene, preview, paperCorner }: SceneState): Paper {
  const proposed = contentBounds(preview.flatMap((item) => item.elements));
  const areas = [sceneBounds(scene), proposed].filter((area) => area !== null);
  return { corner: paperCorner, content: rectUnion(areas) };
}

const MAX_UNDO_STEPS = 500;

export function createSceneStore(initial: SceneData): SceneStore {
  let undoStack: Command[] = [];
  let redoStack: Command[] = [];

  return createStore<SceneState>()((set, get) => {
    const show = (scene: SceneData) =>
      set({
        scene,
        selection: existingIds(scene, get().selection),
        canUndo: undoStack.length > 0,
        canRedo: redoStack.length > 0,
      });

    return {
      scene: initial,
      paperCorner: findPaperCorner(initial),
      selection: [],
      preview: [],
      canUndo: false,
      canRedo: false,

      execute(command) {
        undoStack = [...undoStack, command].slice(-MAX_UNDO_STEPS);
        redoStack = [];
        show(command.apply(get().scene));
      },

      revise(last, build) {
        const { scene } = get();
        const isLatest = last !== null && undoStack.at(-1) === last;
        const before = isLatest ? last.revert(scene) : scene;
        const command = build(before);
        if (!isLatest && !command) return null;
        if (isLatest) undoStack = undoStack.slice(0, -1);
        if (command) {
          undoStack = [...undoStack, command].slice(-MAX_UNDO_STEPS);
          redoStack = [];
        }
        show(command ? command.apply(before) : before);
        return command;
      },

      undo() {
        const command = undoStack.at(-1);
        if (!command) return;
        undoStack = undoStack.slice(0, -1);
        redoStack = [...redoStack, command];
        show(command.revert(get().scene));
      },

      redo() {
        const command = redoStack.at(-1);
        if (!command) return;
        redoStack = redoStack.slice(0, -1);
        undoStack = [...undoStack, command];
        show(command.apply(get().scene));
      },

      setSelection(ids) {
        const { scene, selection } = get();
        const next = existingIds(scene, ids);
        if (!shallow(next, selection)) set({ selection: next });
      },

      setPreview(items) {
        if (!isSamePreview(items, get().preview)) set({ preview: items });
      },
    };
  });
}

function existingIds(scene: SceneData, ids: ElementId[]): ElementId[] {
  return ids.every((id) => id in scene.elements) ? ids : ids.filter((id) => id in scene.elements);
}

function isSamePreview(a: readonly PreviewItem[], b: readonly PreviewItem[]): boolean {
  return a.length === b.length && a.every((item, index) => isSameItem(item, b[index]));
}

function isSameItem(a: PreviewItem, b?: PreviewItem): boolean {
  return (
    b !== undefined &&
    a.proposalId === b.proposalId &&
    a.area === b.area &&
    shallow(a.replacesIds, b.replacesIds) &&
    a.elements.length === b.elements.length &&
    a.elements.every((element, index) => shallow(element, b.elements[index]))
  );
}
