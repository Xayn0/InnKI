/**
 * Applies pending proposals to the scene as it is now, both as ghosts and as undoable commands.
 * Pure: the same proposal can be resolved again after every change the user makes.
 */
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

/** What a proposal does to a particular scene. */
type Resolution =
  | { kind: 'add'; elements: NewElement[] }
  | { kind: 'update'; element: BlockElement }
  | { kind: 'replace'; elements: NewElement[]; elementIds: ElementId[] }
  | { kind: 'move'; elements: CanvasElement[]; elementIds: ElementId[] }
  | { kind: 'remove'; elementIds: ElementId[] }
  /** It creates something in another place, so this scene stays as it is. */
  | { kind: 'elsewhere' }
  /** The user removed what the proposal was about, so there is nothing left to propose. */
  | { kind: 'obsolete' };

/** Whether there is nothing left to decide, because the user removed what the proposal is about. */
export function isObsolete(proposal: PendingProposal, scene: SceneData): boolean {
  return resolve(proposal, scene).kind === 'obsolete';
}

/** The ghost for a proposal, or null when it has nothing to show on this canvas. */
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
        // Synthetic ghost ids keep damage.ts and React keys from colliding with faded originals.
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

/** One command that accepts all given proposals, or null when none of them applies any more. */
export function toAcceptCommand(
  proposals: readonly PendingProposal[],
  scene: SceneData,
): Command | null {
  const commands: Command[] = [];
  let current = scene;
  for (const proposal of proposals) {
    // Each command is built from the result of the previous one, so two proposals about the same
    // element (edit it, then erase it) still apply and undo cleanly.
    const command = toCommand(resolve(proposal, current), current);
    if (!command) continue;
    commands.push(command);
    current = command.apply(current);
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
    case 'add':
      return { kind: 'add', elements: proposal.elements };
    case 'mark': {
      const elements = followTarget([proposal.element], proposal.target, scene);
      return elements ? { kind: 'add', elements } : { kind: 'obsolete' };
    }
    case 'edit': {
      const block = scene.elements[proposal.blockId];
      // The user still sees the new version as a ghost, so accepting it must bring it back.
      if (block?.type !== 'block') return { kind: 'add', elements: [proposal.replacement] };
      const { data, size, scale, offset } = proposal;
      const position = { x: block.x + offset.x, y: block.y + offset.y };
      return { kind: 'update', element: { ...block, ...position, ...size, scale, data } };
    }
    case 'replace': {
      const { target } = proposal;
      const elementIds = target.map(({ id }) => id).filter((id) => id in scene.elements);
      // As with an edit, the clean version stays an answer when the original is gone.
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
            // Only its line breaks may differ. The size was measured with them.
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

/** Moves proposed elements along with the writing they are about. Null when all of that is gone. */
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
