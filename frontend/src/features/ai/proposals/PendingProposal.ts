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
  CanvasElement,
  ElementId,
  Point,
  Size,
  StrokeElement,
} from '@/features/canvas/model/types';
import type { AnswerStyle, DocumentSection } from '../protocol';

/** An element that a proposal is about, and where it was when the proposal was made. */
export interface TargetElement extends Point {
  id: ElementId;
}

/** What the AI has written or drawn, and how it looks: one block, or many strokes of the pen. */
export interface Result {
  data: BlockData;
  elements: Array<BlockElement | StrokeElement>;
  /** Capital height used to compose handwritten strokes, so "larger"/"smaller" scales from it. */
  letterHeight?: number;
}

/** A change of the canvas that the user asked about. */
export type PendingChange =
  | (Result & { id: string; kind: 'add' })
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
      /** Of the text in it, as in BlockElement. */
      scale: number;
      /** Where the new version goes, relative to the block's position. */
      offset: Point;
      /** Takes the block's place if the user deletes it before accepting. */
      replacement: BlockElement;
    }
  | (Result & {
      id: string;
      kind: 'replace';
      /** What the result replaces, handwriting included. */
      target: TargetElement[];
      /** The user compares: only the original is visible for now. */
      showsOriginal: boolean;
    })
  | {
      id: string;
      kind: 'move';
      /** The moved elements in their destination coordinates, keeping their real ids. */
      elements: CanvasElement[];
      target: TargetElement[];
    }
  | { id: string; kind: 'erase'; elementIds: ElementId[] };

/** A new draft next to the current one. It has no place on this canvas. */
export interface PendingDocument {
  id: string;
  kind: 'document';
  style: AnswerStyle;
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
  if (proposal.kind === 'replace' || proposal.kind === 'move') {
    return proposal.target.map(({ id }) => id);
  }
  return [];
}
