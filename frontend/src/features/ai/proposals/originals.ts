/**
 * What the regions stand for that a proposal wants to replace or erase: things on the canvas, or
 * results of earlier answers that the user has not decided about yet.
 */
import {
  pickElements,
  rectUnion,
  type CanvasElement,
  type ElementId,
  type Rect,
  type SceneData,
} from '@/features/canvas';
import type { RunContext } from '../context/buildRunContext';
import type { Surroundings } from './blockPlacement';
import { proposalArea } from './footprint';
import type { PendingProposal, TargetElement } from './PendingProposal';

export interface Original {
  /** What is on the canvas. */
  elements: CanvasElement[];
  /** Pending results of earlier answers. What those would replace is among the elements. */
  pending: PendingProposal[];
  area: Rect | null;
}

/** What some regions stand for right now. */
export function findOriginal(
  regionIds: readonly string[],
  context: RunContext,
  { scene, pending }: Surroundings,
): Original {
  const earlier = pendingAmong(regionIds, context, pending);
  const targets = earlier.flatMap((proposal) => {
    if (proposal.kind === 'replace' || proposal.kind === 'move') {
      return proposal.target.map((target) => target.id);
    }
    return proposal.kind === 'edit' ? [proposal.blockId] : [];
  });
  const elements = removableElements(regionIds, context, scene, earlier, targets);
  const areas = earlier.flatMap((proposal) => proposalArea(proposal, scene) ?? []);
  return { elements, pending: earlier, area: rectUnion(elements) ?? rectUnion(areas) };
}

/** The proposals that some regions stand for, unless the user has decided about them since. */
export function pendingAmong(
  regionIds: readonly string[],
  context: RunContext,
  pending: readonly PendingProposal[],
): PendingProposal[] {
  const ids = regionIds.map((regionId) => context.regions.get(regionId)?.proposalId);
  return pending.filter(({ id }) => ids.includes(id));
}

/**
 * What is still there of some regions, without the pages of a PDF, which are not the AI's to remove.
 * A region that stands for one of the `pending` proposals has nothing on the canvas yet.
 */
export function removableElements(
  regionIds: readonly string[],
  context: RunContext,
  scene: SceneData,
  pending: readonly PendingProposal[],
  alsoIds: readonly ElementId[] = [],
): CanvasElement[] {
  const pendingIds = new Set(pending.map(({ id }) => id));
  const elementIds = new Set<ElementId>(alsoIds);
  for (const regionId of regionIds) {
    const region = context.regions.get(regionId);
    if (!region || (region.proposalId && pendingIds.has(region.proposalId))) continue;
    for (const elementId of region.elementIds) elementIds.add(elementId);
  }
  return pickElements(scene, [...elementIds]).filter((element) => !element.locked);
}

export function targetOf(elements: readonly CanvasElement[]): TargetElement[] {
  return elements.map(({ id, x, y }) => ({ id, x, y }));
}
