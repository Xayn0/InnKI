import type { PaperStyle, SceneData } from '../model/types';
import type { Command } from './Command';

/** Changes the paper pattern (blank, dots, grid, lines). */
export class SetPaperCommand implements Command {
  readonly label = 'Change paper';
  private readonly before: PaperStyle;
  private readonly after: PaperStyle;

  private constructor(before: PaperStyle, after: PaperStyle) {
    this.before = before;
    this.after = after;
  }

  static fromScene(scene: SceneData, paper: PaperStyle): SetPaperCommand {
    return new SetPaperCommand(scene.paper, paper);
  }

  apply(scene: SceneData): SceneData {
    return { ...scene, paper: this.after };
  }

  revert(scene: SceneData): SceneData {
    return { ...scene, paper: this.before };
  }
}
