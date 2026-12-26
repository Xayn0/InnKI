import { create } from 'zustand';
import type { Point, Rect } from '@/features/canvas/model/types';
import type { LibraryItem } from '../model/library';
import type { MoveCheck } from '../model/moving';

export interface ItemDropTarget {
  folderId: string | null;
  check: MoveCheck;
}

export interface ItemDrag {
  items: LibraryItem[];
  pointer: Point;

  target: ItemDropTarget | null;
}

interface ExplorerDragState {
  drag: ItemDrag | null;

  rectangle: Rect | null;

  fileTarget: { folderId: string | null } | null;
}

export const useExplorerDragStore = create<ExplorerDragState>(() => ({
  drag: null,
  rectangle: null,
  fileTarget: null,
}));

export function selectDropFolderId({ drag, fileTarget }: ExplorerDragState) {
  if (fileTarget) return fileTarget.folderId;
  return drag?.target?.check.type === 'allowed' ? drag.target.folderId : undefined;
}
