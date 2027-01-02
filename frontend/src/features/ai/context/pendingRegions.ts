import {
  rectUnion,
  type CanvasElement,
  type ElementId,
  type SceneData,
  type StrokeElement,
} from '@/features/canvas';
import { truncate } from '@/shared/lib/truncate';
import type { PendingProposal } from '../proposals/PendingProposal';
import { toPreviewItem } from '../proposals/resolveProposal';
import { LIMITS } from '../protocol';
import { describeBlock, describeElement } from './describeElement';
import { detectGridDetails } from './detectGrid';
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
  const selectedIds = new Set<string>();
  const selectedElementIds = new Set<ElementId>();
  const kept = regions.filter((region) => {
    const replacedById = ids.has(region.id);
    const replacedByElements =
      superseded.size > 0 &&
      region.elementIds.length > 0 &&
      region.elementIds.every((elementId) => superseded.has(elementId));
    if (replacedById || replacedByElements) {
      if (region.selected) {
        selectedIds.add(region.id);
        for (const elementId of region.elementIds) selectedElementIds.add(elementId);
      }
      return false;
    }
    return true;
  });
  const transferred = pending.map((region) => {
    if (region.selected) return region;
    const inherits =
      selectedIds.has(region.id) ||
      (region.replacesElementIds?.some((elementId) => selectedElementIds.has(elementId)) ?? false);
    return inherits ? { ...region, selected: true } : region;
  });
  return [...kept, ...transferred];
}

function describe(proposal: PendingProposal, scene: SceneData): CanvasRegion | null {
  if (proposal.kind === 'document' || proposal.kind === 'erase') return null;
  const item = toPreviewItem(proposal, scene);

  const elements = item && item.elements.length > 0 ? item.elements : proposedElements(proposal);
  const [first] = elements;
  const bounds = rectUnion(elements);
  if (!first || !bounds) return null;
  const strokes = elements.filter((element): element is StrokeElement => element.type === 'stroke');
  const match = strokes.length > 0 ? detectGridDetails(strokes, bounds) : undefined;
  const grid =
    match && strokes.every((stroke) => match.barStrokeIds.has(stroke.id)) ? match.grid : undefined;
  const replacesElementIds = item && item.replacesIds.length > 0 ? item.replacesIds : undefined;
  return {
    id: proposal.kind === 'move' ? proposal.id : (first.groupId ?? first.id),
    kind: first.type === 'stroke' ? (first.author === 'ai' ? 'ai' : 'ink') : first.type,
    elementIds: elements.map(({ id }) => id),
    bounds,
    selected: false,
    author: first.author,
    content: resolveContent(proposal, strokes, first),
    proposalId: proposal.id,
    ...(grid ? { grid } : {}),
    ...(replacesElementIds ? { replacesElementIds } : {}),
  };
}

function resolveContent(
  proposal: PendingProposal,
  strokes: readonly StrokeElement[],
  first: CanvasElement,
): string | undefined {
  const blockContent = 'data' in proposal ? describeBlock(proposal.data).trim() : '';
  const strokeSource = strokes.find((stroke) => stroke.sourceText)?.sourceText;
  const rawContent = blockContent || strokeSource || describeElement(first);
  return rawContent ? truncate(rawContent, LIMITS.regionText) : undefined;
}

function proposedElements(proposal: PendingProposal) {
  return 'elements' in proposal ? proposal.elements : [];
}
