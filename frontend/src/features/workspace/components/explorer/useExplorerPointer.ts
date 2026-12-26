import { useEffect, useRef, type PointerEvent, type RefObject } from 'react';
import { isOneOfSeveral } from '../../model/explorerSelection';
import type { ExplorerRow } from '../../model/library';
import { useExplorerStore } from '../../state/explorerStore';
import type { ExplorerSurface } from './explorerSurface';
import { startItemDrag } from './startItemDrag';
import { startRectangleSelection } from './startRectangleSelection';

export function useExplorerPointer(
  scrollerRef: RefObject<HTMLElement | null>,
  rows: ExplorerRow[],
) {
  const rowsRef = useRef(rows);
  useEffect(() => {
    rowsRef.current = rows;
  }, [rows]);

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
