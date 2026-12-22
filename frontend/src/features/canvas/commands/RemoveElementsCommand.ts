import { pickElements } from '../model/elements';
import type { CanvasElement, ElementId, SceneData } from '../model/types';
import type { Command } from './Command';
import { withoutElements } from './withoutElements';

/**
 * Removes elements, remembering them and the paint order they came from.
 *
 * Undo restores each element behind its nearest surviving predecessor instead of at a stored
 * index. Indices would be wrong when several removals built from the same scene run in one batch
 * (accepting all AI changes does exactly that).
 */
export class RemoveElementsCommand implements Command {
  readonly label: string;
  private readonly removed: CanvasElement[];
  private readonly originalOrder: readonly ElementId[];

  private constructor(removed: CanvasElement[], originalOrder: ElementId[], label: string) {
    this.removed = removed;
    this.originalOrder = originalOrder;
    this.label = label;
  }

  static fromScene(
    scene: SceneData,
    ids: ElementId[],
    label = 'Remove elements',
  ): RemoveElementsCommand {
    return new RemoveElementsCommand(pickElements(scene, ids), scene.order, label);
  }

  apply(scene: SceneData): SceneData {
    return withoutElements(scene, new Set(this.removed.map((element) => element.id)));
  }

  revert(scene: SceneData): SceneData {
    const elements = { ...scene.elements };
    for (const element of this.removed) elements[element.id] = element;
    return { ...scene, elements, order: this.restoreOrder(scene.order) };
  }

  private restoreOrder(currentOrder: readonly ElementId[]): ElementId[] {
    const current = new Set(currentOrder);
    const removed = new Set(this.removed.map((element) => element.id));

    // Group the removed ids by the surviving element they followed (null = start of the order).
    const followers = new Map<ElementId | null, ElementId[]>();
    let predecessor: ElementId | null = null;
    for (const id of this.originalOrder) {
      if (removed.has(id)) followers.set(predecessor, [...(followers.get(predecessor) ?? []), id]);
      else if (current.has(id)) predecessor = id;
    }
    return [
      ...(followers.get(null) ?? []),
      ...currentOrder.flatMap((id) => [id, ...(followers.get(id) ?? [])]),
    ];
  }
}
