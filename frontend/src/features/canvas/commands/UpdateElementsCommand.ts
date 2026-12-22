import type { CanvasElement, SceneData } from '../model/types';
import type { Command } from './Command';

/** Replaces elements by id, remembering the previous versions for undo. */
export class UpdateElementsCommand implements Command {
  readonly label: string;
  private readonly before: CanvasElement[];
  private readonly after: CanvasElement[];

  private constructor(before: CanvasElement[], after: CanvasElement[], label: string) {
    this.before = before;
    this.after = after;
    this.label = label;
  }

  /** Updates for elements that are not in the scene are ignored. */
  static fromScene(
    scene: SceneData,
    updated: CanvasElement[],
    label = 'Update elements',
  ): UpdateElementsCommand {
    const after = updated.filter((element) => element.id in scene.elements);
    const before = after.flatMap((element) => scene.elements[element.id] ?? []);
    return new UpdateElementsCommand(before, after, label);
  }

  apply(scene: SceneData): SceneData {
    return replaceElements(scene, this.after);
  }

  revert(scene: SceneData): SceneData {
    return replaceElements(scene, this.before);
  }
}

function replaceElements(scene: SceneData, replacements: CanvasElement[]): SceneData {
  const elements = { ...scene.elements };
  for (const element of replacements) elements[element.id] = element;
  return { ...scene, elements };
}
