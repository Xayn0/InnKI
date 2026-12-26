import { pickElements } from '../model/elements';
import type { CanvasElement, ElementId, PaperStyle, SceneData } from '../model/types';

export interface Command {
  readonly label: string;
  apply(scene: SceneData): SceneData;
  revert(scene: SceneData): SceneData;
}

export function withoutElements(scene: SceneData, ids: ReadonlySet<ElementId>): SceneData {
  const elements = { ...scene.elements };
  for (const id of ids) delete elements[id];
  return { ...scene, elements, order: scene.order.filter((id) => !ids.has(id)) };
}

function replaceElements(scene: SceneData, replacements: CanvasElement[]): SceneData {
  const elements = { ...scene.elements };
  for (const element of replacements) elements[element.id] = element;
  return { ...scene, elements };
}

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

export class UpdateElementsCommand implements Command {
  readonly label: string;
  private readonly before: CanvasElement[];
  private readonly after: CanvasElement[];

  private constructor(before: CanvasElement[], after: CanvasElement[], label: string) {
    this.before = before;
    this.after = after;
    this.label = label;
  }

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
