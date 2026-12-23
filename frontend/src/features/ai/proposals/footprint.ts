/** The paper that proposals and existing content take up, so that AI output never covers anything. */
import {
  occupiedAreas as areasOf,
  pickElements,
  rectUnion,
  type Rect,
  type SceneData,
} from '@/features/canvas';
import type { PendingProposal } from './PendingProposal';
import { toPreviewItem } from './resolveProposal';

/** Everything on the canvas, plus the ghosts that are still waiting for a decision. */
export function occupiedAreas(scene: SceneData, pending: readonly PendingProposal[]): Rect[] {
  const ghosts = pending.flatMap((proposal) => toPreviewItem(proposal, scene)?.elements ?? []);
  return [...Object.values(scene.elements), ...ghosts].flatMap(areasOf);
}

/** Bounding box of everything a proposal shows, or of what it would remove. */
export function proposalArea(proposal: PendingProposal, scene: SceneData): Rect | null {
  const item = toPreviewItem(proposal, scene);
  if (!item) return null;
  const { elements, replacesIds } = item;
  const subjects = elements.length > 0 ? elements : pickElements(scene, replacesIds);
  return rectUnion(subjects.flatMap(areasOf));
}
