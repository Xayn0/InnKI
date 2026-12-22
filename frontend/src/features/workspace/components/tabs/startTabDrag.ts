/**
 * Dragging a tab: within its strip, to the other group, or to the right edge to split.
 *
 * Built on pointer events because HTML drag and drop is unreliable with touch. A mouse drags after
 * a few pixels. Touch and pen have to hold for a moment first, since a plain swipe scrolls the
 * strip; holding longer without moving opens the tab's context menu instead.
 */
import type { PointerEvent as ReactPointerEvent } from 'react';
import type { TabRef } from '../../model/editorLayout';
import { useEditorStore } from '../../state/editorStore';
import { useTabDragStore, type TabDropTarget } from '../../state/tabDragStore';
import { findDropTarget } from './findDropTarget';

const MOUSE_SLOP_PX = 6;
const TOUCH_SLOP_PX = 8;
const TOUCH_HOLD_MS = 220;

export function startTabDrag(event: ReactPointerEvent<HTMLElement>, tab: TabRef): void {
  if (event.button !== 0) return;
  const element = event.currentTarget;
  const { pointerId, clientX: startX, clientY: startY } = event;
  const needsHold = event.pointerType !== 'mouse';

  let isHeld = !needsHold;
  const holdTimer = setTimeout(() => (isHeld = true), TOUCH_HOLD_MS);
  const listeners = new AbortController();
  const { signal } = listeners;

  const stop = () => {
    clearTimeout(holdTimer);
    listeners.abort();
    useTabDragStore.setState({ drag: null });
  };

  const move = (moved: PointerEvent) => {
    if (moved.pointerId !== pointerId) return;
    const pointer = { x: moved.clientX, y: moved.clientY };
    if (!useTabDragStore.getState().drag) {
      const distance = Math.hypot(pointer.x - startX, pointer.y - startY);
      if (distance < (needsHold ? TOUCH_SLOP_PX : MOUSE_SLOP_PX)) return;
      // Moving early is a scroll. An open context menu has taken over the long press.
      if (!isHeld || element.dataset.state === 'open') return stop();
    }
    useTabDragStore.setState({ drag: { tab, pointer, target: findDropTarget(tab, pointer) } });
  };

  const drop = (released: PointerEvent) => {
    if (released.pointerId !== pointerId) return;
    const target = useTabDragStore.getState().drag?.target;
    stop();
    if (target) moveTabTo(tab, target);
  };

  window.addEventListener('pointermove', move, { signal });
  window.addEventListener('pointerup', drop, { signal });
  window.addEventListener('pointercancel', stop, { signal });
  window.addEventListener(
    'keydown',
    (pressed) => {
      if (pressed.key === 'Escape') stop();
    },
    { signal },
  );
  // Once the tab is held, the strip must not scroll away under it.
  element.addEventListener(
    'touchmove',
    (touch) => {
      if (isHeld && touch.cancelable) touch.preventDefault();
    },
    { signal, passive: false },
  );
}

function moveTabTo(tab: TabRef, target: TabDropTarget): void {
  const { layout, move, moveToOtherGroup } = useEditorStore.getState();
  switch (target.type) {
    case 'strip':
      return move(tab, target);
    case 'group': {
      const group = layout.groups.find(({ id }) => id === target.groupId);
      return move(tab, { groupId: target.groupId, index: group?.tabs.length ?? 0 });
    }
    case 'split':
      return moveToOtherGroup(tab);
  }
}
