/**
 * Applies pending proposals to the scene as it is now, both as ghosts and as undoable commands.
 * Pure: the same proposal can be resolved again after every change the user makes.
 */
import {
  AddElementsCommand,
  BatchCommand,
  RemoveElementsCommand,
  UpdateElementsCommand,
  type AnnotationElement,
  type BlockElement,
  type Command,
  type ElementId,
  type PreviewItem,
  type SceneData,
} from '@/features/canvas';
import { assertNever } from '@/shared/lib/assert';
import type { PendingProposal, TargetElement } from './PendingProposal';

/** What a proposal does to a particular scene. */
type Resolution =
  | { kind: 'add'; element: BlockElement | AnnotationElement }
  | { kind: 'update'; element: BlockElement }
  | { kind: 'replace'; element: BlockElement; elementIds: ElementId[] }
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
      return { proposalId, elements: [resolution.element], replacesIds: [] };
    case 'update':
      return { proposalId, elements: [resolution.element], replacesIds: [resolution.element.id] };
    case 'replace': {
      const { element, elementIds } = resolution;
      const showsOriginal = proposal.kind === 'replace' && proposal.showsOriginal;
      if (showsOriginal) return { proposalId, elements: [], replacesIds: [], area: element };
      return { proposalId, elements: [element], replacesIds: elementIds };
    }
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
      return new AddElementsCommand([resolution.element], 'Accept AI result');
    case 'update':
      return UpdateElementsCommand.fromScene(scene, [resolution.element], 'Accept AI edit');
    case 'replace': {
      const { element, elementIds } = resolution;
      const commands = [
        RemoveElementsCommand.fromScene(scene, elementIds),
        new AddElementsCommand([element]),
      ];
      return new BatchCommand(commands, 'Accept AI replacement');
    }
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
      return { kind: 'add', element: proposal.element };
    case 'mark': {
      const element = followTarget(proposal.element, proposal.target, scene);
      return element ? { kind: 'add', element } : { kind: 'obsolete' };
    }
    case 'edit': {
      const block = scene.elements[proposal.blockId];
      // The user still sees the new version as a ghost, so accepting it must bring it back.
      if (block?.type !== 'block') return { kind: 'add', element: proposal.replacement };
      const { data, size, offset } = proposal;
      const position = { x: block.x + offset.x, y: block.y + offset.y };
      return { kind: 'update', element: { ...block, ...position, ...size, data } };
    }
    case 'replace': {
      const { target } = proposal;
      const elementIds = target.map(({ id }) => id).filter((id) => id in scene.elements);
      // As with an edit, the clean version stays an answer when the original is gone.
      if (elementIds.length === 0) return { kind: 'add', element: proposal.element };
      const element = followTarget(proposal.element, target, scene) ?? proposal.element;
      return { kind: 'replace', element, elementIds };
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

/** Moves a proposed element along with the writing it is about. Null when all of that is gone. */
function followTarget<T extends AnnotationElement | BlockElement>(
  proposed: T,
  target: readonly TargetElement[],
  scene: SceneData,
): T | null {
  if (target.length === 0) return proposed;
  for (const { id, x, y } of target) {
    const element = scene.elements[id];
    if (!element) continue;
    return { ...proposed, x: proposed.x + element.x - x, y: proposed.y + element.y - y };
  }
  return null;
}
