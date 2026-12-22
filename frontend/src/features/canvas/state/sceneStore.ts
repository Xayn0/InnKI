/**
 * The scene store: one per open document (Factory). Holds the content, the selection and the
 * pending AI proposals, and owns the undo history. Content changes only through commands.
 */
import { createStore, type StoreApi } from 'zustand';
import type { PreviewItem } from '../api';
import type { Command } from '../commands/Command';
import type { ElementId, SceneData } from '../model/types';

export interface SceneState {
  scene: SceneData;
  selection: ElementId[];
  /** Pending AI proposals, drawn as ghosts. */
  preview: PreviewItem[];
  canUndo: boolean;
  canRedo: boolean;
  execute(command: Command): void;
  undo(): void;
  redo(): void;
  setSelection(ids: ElementId[]): void;
  setPreview(items: PreviewItem[]): void;
}

export type SceneStore = StoreApi<SceneState>;

/** Older steps are dropped, so a long session does not hold on to everything ever erased. */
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
      selection: [],
      preview: [],
      canUndo: false,
      canRedo: false,

      execute(command) {
        undoStack = [...undoStack, command].slice(-MAX_UNDO_STEPS);
        redoStack = [];
        show(command.apply(get().scene));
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
        set({ selection: existingIds(get().scene, ids) });
      },

      setPreview(items) {
        set({ preview: items });
      },
    };
  });
}

/** Drops ids that are not in the scene. Returns the same array when nothing changed. */
function existingIds(scene: SceneData, ids: ElementId[]): ElementId[] {
  return ids.every((id) => id in scene.elements) ? ids : ids.filter((id) => id in scene.elements);
}
