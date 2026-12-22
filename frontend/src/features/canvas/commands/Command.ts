import type { SceneData } from '../model/types';

/**
 * Command pattern: every change to a scene's persisted content is a Command.
 *
 * Commands are pure: `apply` and `revert` take a scene and return a NEW scene without mutating
 * the input. A command captures everything it needs at construction time (e.g. a remove command
 * stores the removed elements and their paint-order indices), so `revert(apply(s))` restores `s`.
 *
 * The scene store keeps an undo stack of applied commands; user drawing, lasso moves, erasing and
 * accepting AI proposals all go through the same path, so all of them are undoable.
 */
export interface Command {
  /** Human-readable label for UI and debugging, e.g. "Draw stroke" or "Accept AI change". */
  readonly label: string;
  apply(scene: SceneData): SceneData;
  revert(scene: SceneData): SceneData;
}
