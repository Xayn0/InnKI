import { useEffect, useRef, type PointerEvent, type RefObject } from 'react';
import { isOneOfSeveral } from '../../model/explorerSelection';
import type { ExplorerRow } from '../../model/library';
import { useExplorerStore } from '../../state/explorerStore';
import type { ExplorerSurface } from './explorerSurface';
import { startItemDrag } from './startItemDrag';
import { startRectangleSelection } from './startRectangleSelection';

/**
 * Decides what a press in the explorer can become: dragging what is under the pointer, or drawing a
 * selection rectangle. A pen is as precise as a mouse and does the same. A finger scrolls, as on the
 * canvas, so it only drags after resting on an item. Several selected rows look like one block, so they
 * can be grabbed anywhere. Spread the result on the tree.
 */
export function useExplorerPointer(
  scrollerRef: RefObject<HTMLElement | null>,
  rows: ExplorerRow[],
) {
  const rowsRef = useRef(rows);
  useEffect(() => {
    rowsRef.current = rows;
  }, [rows]);

  // Browsers decide as soon as the pen touches down whether it scrolls, so this happens while it
  // still hovers.
  const setPenScrolls = (event: PointerEvent, canScroll: boolean) => {
    if (event.pointerType !== 'pen' || !scrollerRef.current) return;
    scrollerRef.current.style.touchAction = canScroll ? '' : 'none';
  };

  return {
    onPointerEnter: (event: PointerEvent) => setPenScrolls(event, false),
    onPointerLeave: (event: PointerEvent) => setPenScrolls(event, true),
    onPointerDown: ({ nativeEvent: press, currentTarget: tree }: PointerEvent<HTMLElement>) => {
      const { target } = press;
      const scroller = scrollerRef.current;
      // The menus of the rows are elsewhere in the document, but React passes their events on.
      if (!scroller || !(target instanceof Element) || !tree.contains(target)) return;
      if (press.button !== 0 || !press.isPrimary) return;

      const surface: ExplorerSurface = { scroller, tree, getRows: () => rowsRef.current };
      const isTouch = press.pointerType === 'touch';
      const itemId = target.closest<HTMLElement>('[data-item-id]')?.dataset.itemId;
      const item = rows.find((row) => row.item.id === itemId)?.item;
      const isAdding = press.ctrlKey || press.metaKey || press.shiftKey;
      const { selection } = useExplorerStore.getState();
      const isGrabbed = item && !isAdding && isOneOfSeveral(rows, selection, item.id);
      if (item && (isTouch || isGrabbed || target.closest('[data-item-grip]'))) {
        startItemDrag(press, item, surface);
      } else if (!isTouch) {
        startRectangleSelection(press, surface);
      }
    },
  };
}
