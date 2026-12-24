/** Command pattern: replaces the entire canvas scene in one undoable step when restoring a version. */
import type { Command, SceneData } from '@/features/canvas';

export class ReplaceSceneCommand implements Command {
  readonly label = 'Restore version';
  private readonly before: SceneData;
  private readonly after: SceneData;

  constructor(before: SceneData, after: SceneData) {
    this.before = before;
    this.after = after;
  }

  apply(): SceneData {
    return this.after;
  }

  revert(): SceneData {
    return this.before;
  }
}
