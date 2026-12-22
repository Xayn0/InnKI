/**
 * Finds out where a dragged tab would land. Strips, tabs and editor areas are recognized by the
 * data attributes `data-tab-strip`, `data-tab-group` + `data-tab-index` and `data-editor-group`.
 */
import type { Point } from '@/features/canvas/model/types';
import type { TabPosition, TabRef } from '../../model/editorLayout';
import { useEditorStore } from '../../state/editorStore';
import { isCompactScreen } from '../../state/panelStore';
import type { TabDropTarget } from '../../state/tabDragStore';

export function findDropTarget(tab: TabRef, { x, y }: Point): TabDropTarget | null {
  const element = document.elementFromPoint(x, y);

  const strip = element?.closest('[data-tab-strip]');
  if (strip) {
    const tabs = [...strip.querySelectorAll<HTMLElement>('[data-tab-index]')].map(measureTab);
    const position = dropPosition(tabs, x);
    return position && { type: 'strip', ...position };
  }

  const area = element?.closest<HTMLElement>('[data-editor-group]');
  const groupId = area?.dataset.editorGroup;
  if (!area || !groupId) return null;
  if (groupId !== tab.groupId) return { type: 'group', groupId };

  const { groups } = useEditorStore.getState().layout;
  const canSplit = groups.length === 1 && groups[0] && groups[0].tabs.length > 1;
  const { left, width } = area.getBoundingClientRect();
  return canSplit && !isCompactScreen() && x > left + width / 2 ? { type: 'split' } : null;
}

interface MeasuredTab extends TabPosition {
  left: number;
  width: number;
}

/** The position before the first tab whose middle is right of `x`, or after the last tab. */
export function dropPosition(tabs: MeasuredTab[], x: number): TabPosition | null {
  const next = tabs.find(({ left, width }) => x < left + width / 2);
  if (next) return { groupId: next.groupId, index: next.index };
  const last = tabs.at(-1);
  return last ? { groupId: last.groupId, index: last.index + 1 } : null;
}

function measureTab(element: HTMLElement): MeasuredTab {
  const { left, width } = element.getBoundingClientRect();
  const { tabGroup = '', tabIndex = '0' } = element.dataset;
  return { groupId: tabGroup, index: Number(tabIndex), left, width };
}
