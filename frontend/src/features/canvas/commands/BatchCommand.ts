import type { SceneData } from '../model/types';
import type { Command } from './Command';

/** Several commands as one undo step: applied in order, reverted in reverse order. */
export class BatchCommand implements Command {
  readonly commands: Command[];
  readonly label: string;

  constructor(commands: Command[], label: string) {
    this.commands = commands;
    this.label = label;
  }

  apply(scene: SceneData): SceneData {
    return this.commands.reduce((current, command) => command.apply(current), scene);
  }

  revert(scene: SceneData): SceneData {
    return this.commands.reduceRight((current, command) => command.revert(current), scene);
  }
}
