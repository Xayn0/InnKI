import type { CanvasElement, SceneData } from '../model/types';
import type { Command } from './Command';
import { withoutElements } from './withoutElements';

/** Appends elements to the end of the paint order. */
export class AddElementsCommand implements Command {
  readonly label: string;
  readonly elements: CanvasElement[];

  constructor(elements: CanvasElement[], label = 'Add elements') {
    this.elements = elements;
    this.label = label;
  }

  apply(scene: SceneData): SceneData {
    const elements = { ...scene.elements };
    for (const element of this.elements) elements[element.id] = element;
    return {
      ...scene,
      elements,
      order: [...scene.order, ...this.elements.map((element) => element.id)],
    };
  }

  revert(scene: SceneData): SceneData {
    return withoutElements(scene, new Set(this.elements.map((element) => element.id)));
  }
}
