/** The tab being dragged and where it would land. Shared by both tab strips and the editor area. */
import { create } from 'zustand';
import type { Point } from '@/features/canvas/model/types';
import type { TabPosition, TabRef } from '../model/editorLayout';

export type TabDropTarget =
  | ({ type: 'strip' } & TabPosition)
  /** Anywhere on the other group's canvas: adds the tab to that group. */
  | { type: 'group'; groupId: string }
  /** The right half of a single group: creates the second group. */
  | { type: 'split' };

interface TabDragState {
  drag: { tab: TabRef; pointer: Point; target: TabDropTarget | null } | null;
}

export const useTabDragStore = create<TabDragState>(() => ({ drag: null }));
