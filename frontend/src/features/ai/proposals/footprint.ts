/** The paper that proposals and existing content take up, so that AI output never covers anything. */
import {
  occupiedAreas as areasOf,
  pickElements,
  rectUnion,
  type ElementId,
  type Rect,
  type SceneData,
} from '@/features/canvas';
import type { PendingProposal } from './PendingProposal';
import { toPreviewItem } from './resolveProposal';

/** Everything on the canvas, plus the ghosts that are still waiting for a decision. */
export function occupiedAreas(
  scene: SceneData,
  pending: readonly PendingProposal[],
  /** Elements that are about to make room. */
  except: readonly ElementId[] = [],
): Rect[] {
  const elements = Object.values(scene.elements).filter(({ id }) => !except.includes(id));
  const ghosts = pending.flatMap((proposal) => {
    const { elements: shown = [], area } = toPreviewItem(proposal, scene) ?? {};
    // The gaps between the strokes of a handwritten result belong to it.
    const isHandwritten = shown.some(({ type }) => type === 'stroke');
    const whole = area ?? (isHandwritten ? rectUnion(shown) : null);
    return whole ? [whole] : shown.flatMap(areasOf);
  });
  return [...elements.flatMap(areasOf), ...ghosts];
}

/** Bounding box of everything a proposal shows, or of what it would remove. */
export function proposalArea(proposal: PendingProposal, scene: SceneData): Rect | null {
  const item = toPreviewItem(proposal, scene);
  if (!item) return null;
  const { elements, replacesIds, area } = item;
  if (area) return area;
  const subjects = elements.length > 0 ? elements : pickElements(scene, replacesIds);
  return rectUnion(subjects.flatMap(areasOf));
}
