import { create } from 'zustand';
import type { Point } from '@/features/canvas/model/types';
import type { TabPosition, TabRef } from '../model/editorLayout';

export type TabDropTarget =
  ({ type: 'strip' } & TabPosition) | { type: 'group'; groupId: string } | { type: 'split' };

interface TabDragState {
  drag: { tab: TabRef; pointer: Point; target: TabDropTarget | null } | null;
}

export const useTabDragStore = create<TabDragState>(() => ({ drag: null }));
