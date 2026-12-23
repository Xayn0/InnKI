/**
 * The results that the user has not decided about yet, as regions. The AI has to know about them: "no,
 * do it differently" is about them, and it can take them back or replace them.
 */
import { rectUnion, type SceneData } from '@/features/canvas';
import type { PendingProposal } from '../proposals/PendingProposal';
import { toPreviewItem } from '../proposals/resolveProposal';
import { describeBlock, describeElement } from './describeElement';
import type { CanvasRegion } from './findRegions';

/** Proposals to erase something or to create a document show nothing of their own on the canvas. */
export function pendingRegions(
  pending: readonly PendingProposal[],
  scene: SceneData,
): CanvasRegion[] {
  return pending.flatMap((proposal) => describe(proposal, scene) ?? []);
}

/** `regions` with the pending ones. An edited block is listed once, with its new content. */
export function withPending(
  regions: readonly CanvasRegion[],
  pending: readonly CanvasRegion[],
): CanvasRegion[] {
  const ids = new Set(pending.map(({ id }) => id));
  return [...regions.filter(({ id }) => !ids.has(id)), ...pending];
}

function describe(proposal: PendingProposal, scene: SceneData): CanvasRegion | null {
  if (proposal.kind === 'document' || proposal.kind === 'erase') return null;
  const item = toPreviewItem(proposal, scene);
  // While the user compares a clean version with the original, there is only its place to go by.
  const elements = item && item.elements.length > 0 ? item.elements : proposedElements(proposal);
  const [first] = elements;
  const bounds = rectUnion(elements);
  if (!first || !bounds) return null;
  return {
    id: proposal.kind === 'move' ? proposal.id : (first.groupId ?? first.id),
    kind: first.type === 'stroke' ? 'ink' : first.type,
    elementIds: elements.map(({ id }) => id),
    bounds,
    selected: false,
    content: 'data' in proposal ? describeBlock(proposal.data) : describeElement(first),
    proposalId: proposal.id,
  };
}

function proposedElements(proposal: PendingProposal) {
  return 'elements' in proposal ? proposal.elements : [];
}
