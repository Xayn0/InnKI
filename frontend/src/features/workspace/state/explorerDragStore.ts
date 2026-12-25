/** What the pointer is doing in the explorer: moving items, drawing a rectangle or bringing files. */
import { create } from 'zustand';
import type { Point, Rect } from '@/features/canvas/model/types';
import type { LibraryItem } from '../model/library';
import type { MoveCheck } from '../model/moving';

export interface ItemDropTarget {
  /** Null for the first level of the loose notes. */
  folderId: string | null;
  check: MoveCheck;
}

export interface ItemDrag {
  items: LibraryItem[];
  pointer: Point;
  /** Null while the pointer is outside of the explorer. */
  target: ItemDropTarget | null;
}

interface ExplorerDragState {
  drag: ItemDrag | null;
  /** The rectangle that selects the rows it touches, relative to the tree. */
  rectangle: Rect | null;
  /** Where files from the desktop would go. */
  fileTarget: { folderId: string | null } | null;
}

export const useExplorerDragStore = create<ExplorerDragState>(() => ({
  drag: null,
  rectangle: null,
  fileTarget: null,
}));

/**
 * The folder that would take what is being dropped: null for the loose notes, undefined for none.
 */
export function selectDropFolderId({ drag, fileTarget }: ExplorerDragState) {
  if (fileTarget) return fileTarget.folderId;
  return drag?.target?.check.type === 'allowed' ? drag.target.folderId : undefined;
}
