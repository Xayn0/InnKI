/**
 * The scene store: one per open document (Factory). Holds the content, the selection and the
 * pending AI proposals, and owns the undo history. Content changes only through commands.
 */
import { createStore, type StoreApi } from 'zustand';
import { shallow } from 'zustand/shallow';
import type { PreviewItem } from '../api';
import type { Command } from '../commands/Command';
import { rectUnion } from '../model/geometry';
import { contentBounds, findPaperCorner, sceneBounds, type Paper } from '../model/paper';
import type { ElementId, Point, SceneData } from '../model/types';

export interface SceneState {
  scene: SceneData;
  /** Where the paper of a draft begins, see model/paper.ts. Fixed while the document is open. */
  readonly paperCorner: Point | null;
  selection: ElementId[];
  /** Pending AI proposals, drawn as ghosts. */
  preview: PreviewItem[];
  canUndo: boolean;
  canRedo: boolean;
  execute(command: Command): void;
  /**
   * For a step that grows while the user is at it, such as typing. The new version is built from the
   * scene before `last` and takes its place. If `last` is not the latest step any more, because
   * something else changed or it was undone, the new version is a step of its own. Building null
   * means that nothing is left of the step. Returns what to pass as `last` the next time.
   */
  revise(last: Command | null, build: (before: SceneData) => Command | null): Command | null;
  undo(): void;
  redo(): void;
  setSelection(ids: ElementId[]): void;
  setPreview(items: PreviewItem[]): void;
}

export type SceneStore = StoreApi<SceneState>;

/** What limits the views of a document. Pending proposals can be looked at like the rest. */
export function paperOf({ scene, preview, paperCorner }: SceneState): Paper {
  const proposed = contentBounds(preview.flatMap((item) => item.elements));
  const areas = [sceneBounds(scene), proposed].filter((area) => area !== null);
  return { corner: paperCorner, content: rectUnion(areas) };
}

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

      // Both are often set to what they already are, for example at the start of every stroke. Telling
      // everyone about it then would only take time from the pen.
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

/** Drops ids that are not in the scene. Returns the same array when nothing changed. */
function existingIds(scene: SceneData, ids: ElementId[]): ElementId[] {
  return ids.every((id) => id in scene.elements) ? ids : ids.filter((id) => id in scene.elements);
}

/** Whether two lists of ghosts look the same, also when their elements were worked out anew. */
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
