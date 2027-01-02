import {
  AddElementsCommand,
  BatchCommand,
  rectUnion,
  RemoveElementsCommand,
  UpdateElementsCommand,
  type AnnotationElement,
  type BlockElement,
  type CanvasElement,
  type Command,
  type ElementId,
  type PreviewItem,
  type SceneData,
  type StrokeElement,
} from '@/features/canvas';
import { assertNever } from '@/shared/lib/assert';
import type { PendingProposal, TargetElement } from './PendingProposal';

type NewElement = BlockElement | StrokeElement | AnnotationElement;

type Resolution =
  | { kind: 'add'; elements: NewElement[] }
  | { kind: 'update'; element: BlockElement }
  | { kind: 'replace'; elements: NewElement[]; elementIds: ElementId[] }
  | { kind: 'move'; elements: CanvasElement[]; elementIds: ElementId[] }
  | { kind: 'remove'; elementIds: ElementId[] }
  | { kind: 'elsewhere' }
  | { kind: 'obsolete' };

export function isObsolete(proposal: PendingProposal, scene: SceneData): boolean {
  return resolve(proposal, scene).kind === 'obsolete';
}

export function toPreviewItem(proposal: PendingProposal, scene: SceneData): PreviewItem | null {
  const proposalId = proposal.id;
  const resolution = resolve(proposal, scene);
  switch (resolution.kind) {
    case 'add':
      return { proposalId, elements: resolution.elements, replacesIds: [] };
    case 'update':
      return { proposalId, elements: [resolution.element], replacesIds: [resolution.element.id] };
    case 'replace': {
      const { elements, elementIds } = resolution;
      const showsOriginal = proposal.kind === 'replace' && proposal.showsOriginal;
      if (!showsOriginal) return { proposalId, elements, replacesIds: elementIds };
      const area = rectUnion(elements) ?? undefined;
      return { proposalId, elements: [], replacesIds: [], area };
    }
    case 'move':
      return {
        proposalId,

        elements: resolution.elements.map((element) => ({ ...element, id: `${element.id}#move` })),
        replacesIds: resolution.elementIds,
      };
    case 'remove':
      return { proposalId, elements: [], replacesIds: resolution.elementIds };
    case 'elsewhere':
    case 'obsolete':
      return null;
    default:
      return assertNever(resolution);
  }
}

export function toPreviewItems(
  proposals: readonly PendingProposal[],
  scene: SceneData,
): PreviewItem[] {
  const items: PreviewItem[] = [];
  let current = scene;
  for (const proposal of proposals) {
    const item = toPreviewItem(proposal, current);
    if (item) items.push(item);
    if (proposal.kind === 'move' || proposal.kind === 'edit') {
      const command = toCommand(resolve(proposal, current), current);
      if (command) current = command.apply(current);
    }
  }
  return items;
}

export function toAcceptCommand(
  proposals: readonly PendingProposal[],
  scene: SceneData,
): Command | null {
  const commands: Command[] = [];
  let current = scene;
  let projected = scene;
  for (const proposal of proposals) {
    const resolutionScene = proposal.kind === 'add' ? projected : current;
    const command = toCommand(resolve(proposal, resolutionScene), current);
    if (!command) continue;
    commands.push(command);
    current = command.apply(current);
    if (proposal.kind === 'move' || proposal.kind === 'edit') {
      const projectedCommand = toCommand(resolve(proposal, projected), projected);
      if (projectedCommand) projected = projectedCommand.apply(projected);
    }
  }
  const [first] = commands;
  if (!first) return null;
  return commands.length === 1 ? first : new BatchCommand(commands, 'Accept AI changes');
}

function toCommand(resolution: Resolution, scene: SceneData): Command | null {
  switch (resolution.kind) {
    case 'add':
      return new AddElementsCommand(resolution.elements, 'Accept AI result');
    case 'update':
      return UpdateElementsCommand.fromScene(scene, [resolution.element], 'Accept AI edit');
    case 'replace': {
      const { elements, elementIds } = resolution;
      const commands = [
        RemoveElementsCommand.fromScene(scene, elementIds),
        new AddElementsCommand(elements),
      ];
      return new BatchCommand(commands, 'Accept AI replacement');
    }
    case 'move':
      return UpdateElementsCommand.fromScene(scene, resolution.elements, 'Accept AI move');
    case 'remove':
      return RemoveElementsCommand.fromScene(scene, resolution.elementIds, 'Accept AI erase');
    case 'elsewhere':
    case 'obsolete':
      return null;
    default:
      return assertNever(resolution);
  }
}

function resolve(proposal: PendingProposal, scene: SceneData): Resolution {
  switch (proposal.kind) {
    case 'add': {
      const elements = proposal.target
        ? (followTarget(proposal.elements, proposal.target, scene) ?? proposal.elements)
        : proposal.elements;
      return { kind: 'add', elements };
    }
    case 'mark': {
      const elements = followTarget([proposal.element], proposal.target, scene);
      return elements ? { kind: 'add', elements } : { kind: 'obsolete' };
    }
    case 'edit': {
      const block = scene.elements[proposal.blockId];

      if (block?.type !== 'block') return { kind: 'add', elements: [proposal.replacement] };
      const { data, size, scale, offset } = proposal;
      const position = { x: block.x + offset.x, y: block.y + offset.y };
      return { kind: 'update', element: { ...block, ...position, ...size, scale, data } };
    }
    case 'replace': {
      const { target } = proposal;
      const elementIds = target.map(({ id }) => id).filter((id) => id in scene.elements);

      if (elementIds.length === 0) return { kind: 'add', elements: proposal.elements };
      const elements = followTarget(proposal.elements, target, scene) ?? proposal.elements;
      return { kind: 'replace', elements, elementIds };
    }
    case 'move': {
      const existing = proposal.elements.filter(({ id }) => id in scene.elements);
      if (existing.length === 0) return { kind: 'obsolete' };
      const elements = existing.map((moved) => {
        const current = scene.elements[moved.id];
        if (!current) return moved;
        if (current.type === 'stroke' && moved.type === 'stroke') {
          return {
            ...current,
            x: moved.x,
            y: moved.y,
            width: moved.width,
            height: moved.height,
            size: moved.size,
            points: moved.points,
          };
        }
        if (current.type === 'block' && moved.type === 'block') {
          return {
            ...current,
            x: moved.x,
            y: moved.y,
            width: moved.width,
            height: moved.height,

            data: moved.data,
            scale: moved.scale,
          };
        }
        if (current.type === 'text' && moved.type === 'text') {
          return {
            ...current,
            x: moved.x,
            y: moved.y,
            width: moved.width,
            height: moved.height,
            fontSize: moved.fontSize,
          };
        }
        if (current.type === 'image' && moved.type === 'image') {
          return {
            ...current,
            x: moved.x,
            y: moved.y,
            width: moved.width,
            height: moved.height,
          };
        }
        if (current.type === 'annotation' && moved.type === 'annotation') {
          return {
            ...current,
            x: moved.x,
            y: moved.y,
            width: moved.width,
            height: moved.height,
            scale: moved.scale,
            noteOffset: moved.noteOffset,
          };
        }
        return { ...current, x: moved.x, y: moved.y };
      });
      return { kind: 'move', elements, elementIds: elements.map(({ id }) => id) };
    }
    case 'erase': {
      const elementIds = proposal.elementIds.filter((id) => id in scene.elements);
      return elementIds.length > 0 ? { kind: 'remove', elementIds } : { kind: 'obsolete' };
    }
    case 'document':
      return { kind: 'elsewhere' };
    default:
      return assertNever(proposal);
  }
}

function followTarget<T extends NewElement>(
  proposed: T[],
  target: readonly TargetElement[],
  scene: SceneData,
): T[] | null {
  if (target.length === 0) return proposed;
  const original = target.find(({ id }) => id in scene.elements);
  const element = original && scene.elements[original.id];
  if (!element) return null;
  const offset = { x: element.x - original.x, y: element.y - original.y };
  if (offset.x === 0 && offset.y === 0) return proposed;
  return proposed.map((part) => ({ ...part, x: part.x + offset.x, y: part.y + offset.y }));
}
