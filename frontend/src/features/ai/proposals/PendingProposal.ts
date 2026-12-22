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

/** An element that a mark belongs to, and where it was when the mark was made. */
export interface MarkedElement extends Point {
  id: ElementId;
}

export type PendingProposal =
  | { id: string; kind: 'add'; element: BlockElement }
  | {
      id: string;
      kind: 'mark';
      element: AnnotationElement;
      /** Empty when the mark is on a spot without elements, such as a line on a PDF page. */
      target: MarkedElement[];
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
  | { id: string; kind: 'erase'; elementIds: ElementId[] };
