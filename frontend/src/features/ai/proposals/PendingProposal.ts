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

export interface TargetElement extends Point {
  id: ElementId;
}

export interface Result {
  data: BlockData;
  elements: Array<BlockElement | StrokeElement>;

  letterHeight?: number;
  isDrawing?: boolean;
}

export type PendingChange =
  | (Result & { id: string; kind: 'add'; target?: TargetElement[] })
  | {
      id: string;
      kind: 'mark';
      element: AnnotationElement;

      target: TargetElement[];
    }
  | {
      id: string;
      kind: 'edit';
      blockId: ElementId;
      data: BlockData;
      size: Size;

      scale: number;

      offset: Point;

      replacement: BlockElement;
    }
  | (Result & {
      id: string;
      kind: 'replace';

      target: TargetElement[];

      showsOriginal: boolean;
    })
  | {
      id: string;
      kind: 'move';

      elements: CanvasElement[];
      target: TargetElement[];
    }
  | { id: string; kind: 'erase'; elementIds: ElementId[] };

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

export function changesAnyOf(proposal: PendingProposal, ids: readonly ElementId[]): boolean {
  return changedElementIds(proposal).some((id) => ids.includes(id));
}

export function changedElementIds(proposal: PendingProposal): ElementId[] {
  if (proposal.kind === 'edit') return [proposal.blockId];
  if (proposal.kind === 'replace' || proposal.kind === 'move') {
    return proposal.target.map(({ id }) => id);
  }
  return [];
}
