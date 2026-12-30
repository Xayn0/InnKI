import {
  pickElements,
  rectUnion,
  type CanvasElement,
  type ElementId,
  type Rect,
  type SceneData,
} from '@/features/canvas';
import type { RunContext } from '../context/buildRunContext';
import { resolveRegion } from '../context/resolveId';
import type { Surroundings } from './blockPlacement';
import { proposalArea } from './footprint';
import type { PendingProposal, TargetElement } from './PendingProposal';

export interface Original {
  elements: CanvasElement[];

  pending: PendingProposal[];
  area: Rect | null;
}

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

export function pendingAmong(
  regionIds: readonly string[],
  context: RunContext,
  pending: readonly PendingProposal[],
): PendingProposal[] {
  const ids = regionIds.map((regionId) => resolveRegion(regionId, context)?.proposalId);
  return pending.filter(({ id }) => ids.includes(id));
}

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
    const region = resolveRegion(regionId, context);
    if (region) {
      if (region.proposalId && pendingIds.has(region.proposalId)) continue;
      for (const elementId of region.elementIds) elementIds.add(elementId);
    } else if (regionId in scene.elements) {
      elementIds.add(regionId);
    }
  }
  return pickElements(scene, [...elementIds]).filter((element) => !element.locked);
}

export function targetOf(elements: readonly CanvasElement[]): TargetElement[] {
  return elements.map(({ id, x, y }) => ({ id, x, y }));
}
