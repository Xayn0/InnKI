/**
 * A proposal that waits for the user's decision, already translated to world coordinates.
 *
 * It describes a change rather than a finished scene, because the user may go on moving, editing
 * and erasing things until they decide. `resolveProposal` applies it to the scene of that moment.
 */
import type {
  AnnotationElement,
  BlockData,
  BlockElement,
  ElementId,
  Point,
  Size,
} from '@/features/canvas/model/types';
import type { DocumentSection } from '../protocol';

/** An element that a proposal is about, and where it was when the proposal was made. */
export interface TargetElement extends Point {
  id: ElementId;
}

/** A change of the canvas that the user asked about. */
export type PendingChange =
  | { id: string; kind: 'add'; element: BlockElement }
  | {
      id: string;
      kind: 'mark';
      element: AnnotationElement;
      /** Empty when the mark is on a spot without elements, such as a line on a PDF page. */
      target: TargetElement[];
    }
  | {
      id: string;
      kind: 'edit';
      blockId: ElementId;
      data: BlockData;
      size: Size;
      /** Where the new version goes, relative to the block's position. */
      offset: Point;
      /** Takes the block's place if the user deletes it before accepting. */
      replacement: BlockElement;
    }
  | {
      id: string;
      kind: 'replace';
      element: BlockElement;
      /** What the element replaces, handwriting included. */
      target: TargetElement[];
      /** The user compares: only the original is visible for now. */
      showsOriginal: boolean;
    }
  | { id: string; kind: 'erase'; elementIds: ElementId[] };

/** A new draft next to the current one. It has no place on this canvas. */
export interface PendingDocument {
  id: string;
  kind: 'document';
  title: string;
  sections: DocumentSection[];
}

export type PendingProposal = PendingChange | PendingDocument;

export function isDocument(proposal: PendingProposal): proposal is PendingDocument {
  return proposal.kind === 'document';
}

/** Whether a proposal would put a new version in the place of one of these elements. */
export function changesAnyOf(proposal: PendingProposal, ids: readonly ElementId[]): boolean {
  return changedElementIds(proposal).some((id) => ids.includes(id));
}

/** The elements that a proposal has a new version of. */
export function changedElementIds(proposal: PendingProposal): ElementId[] {
  if (proposal.kind === 'edit') return [proposal.blockId];
  if (proposal.kind === 'replace') return proposal.target.map(({ id }) => id);
  return [];
}
