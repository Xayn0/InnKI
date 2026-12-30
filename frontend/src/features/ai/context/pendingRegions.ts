import { rectUnion, type ElementId, type SceneData, type StrokeElement } from '@/features/canvas';
import type { PendingProposal } from '../proposals/PendingProposal';
import { toPreviewItem } from '../proposals/resolveProposal';
import { describeBlock, describeElement } from './describeElement';
import { detectGrid } from './detectGrid';
import type { CanvasRegion } from './findRegions';

export function pendingRegions(
  pending: readonly PendingProposal[],
  scene: SceneData,
): CanvasRegion[] {
  return pending.flatMap((proposal) => describe(proposal, scene) ?? []);
}

export function withPending(
  regions: readonly CanvasRegion[],
  pending: readonly CanvasRegion[],
): CanvasRegion[] {
  const ids = new Set(pending.map(({ id }) => id));
  const superseded = new Set<ElementId>(
    pending.flatMap((region) => region.replacesElementIds ?? []),
  );
  return [
    ...regions.filter((region) => {
      if (ids.has(region.id)) return false;
      if (
        superseded.size > 0 &&
        region.elementIds.length > 0 &&
        region.elementIds.every((elementId) => superseded.has(elementId))
      ) {
        return false;
      }
      return true;
    }),
    ...pending,
  ];
}

function describe(proposal: PendingProposal, scene: SceneData): CanvasRegion | null {
  if (proposal.kind === 'document' || proposal.kind === 'erase') return null;
  const item = toPreviewItem(proposal, scene);

  const elements = item && item.elements.length > 0 ? item.elements : proposedElements(proposal);
  const [first] = elements;
  const bounds = rectUnion(elements);
  if (!first || !bounds) return null;
  const strokes = elements.filter((element): element is StrokeElement => element.type === 'stroke');
  const grid = strokes.length > 0 ? detectGrid(strokes, bounds) : undefined;
  const replacesElementIds = item && item.replacesIds.length > 0 ? item.replacesIds : undefined;
  return {
    id: proposal.kind === 'move' ? proposal.id : (first.groupId ?? first.id),
    kind: first.type === 'stroke' ? (first.author === 'ai' ? 'ai' : 'ink') : first.type,
    elementIds: elements.map(({ id }) => id),
    bounds,
    selected: false,
    author: first.author,
    content: 'data' in proposal ? describeBlock(proposal.data) : describeElement(first),
    proposalId: proposal.id,
    ...(grid ? { grid } : {}),
    ...(replacesElementIds ? { replacesElementIds } : {}),
  };
}

function proposedElements(proposal: PendingProposal) {
  return 'elements' in proposal ? proposal.elements : [];
}
