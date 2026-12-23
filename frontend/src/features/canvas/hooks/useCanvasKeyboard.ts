import { useEffect, type RefObject } from 'react';
import { assertNever } from '@/shared/lib/assert';
import type { PointerRouter } from '../engine/input/PointerRouter';
import { receivesKeyboard } from '../state/keyboardFocus';
import {
  deleteSelection,
  duplicateSelection,
  nudgeSelection,
  selectAll,
  type Nudge,
} from '../state/selectionActions';
import { matchShortcut, type CanvasAction } from '../state/shortcuts';
import { useToolStore } from '../state/toolStore';
import { writeWithKeyboard } from '../text/placeText';
import type { CanvasContextValue } from './canvasContext';

/** How far an arrow key moves the selection on screen, with and without Shift. */
const NUDGE_PX = { near: 10, far: 50 };
/** Without a selection, the arrows move the view. */
const PAN_PX = { near: 60, far: 300 };

/** Keyboard shortcuts of one canvas, and panning while the space bar is held. */
export function useCanvasKeyboard(
  rootRef: RefObject<HTMLElement | null>,
  routerRef: RefObject<PointerRouter | null>,
  { store, view, camera }: CanvasContextValue,
): void {
  useEffect(() => {
    const listeners = new AbortController();
    const { signal } = listeners;

    let lastNudge: Nudge | null = null;

    const move = ({ direction, far }: Extract<CanvasAction, { kind: 'move' }>) => {
      const distance = far ? 'far' : 'near';
      if (store.getState().selection.length > 0) {
        const step = NUDGE_PX[distance] / view.getState().camera.zoom;
        const offset = { x: direction.x * step, y: direction.y * step };
        lastNudge = nudgeSelection(store, offset, lastNudge);
      } else {
        const step = -PAN_PX[distance];
        camera.panBy({ x: direction.x * step, y: direction.y * step });
      }
    };

    const run = (action: CanvasAction) => {
      const { undo, redo, scene, setSelection } = store.getState();
      switch (action.kind) {
        case 'tool':
          return useToolStore.getState().setTool(action.tool);
        case 'write':
          return writeWithKeyboard({ store, view, camera });
        case 'move':
          return move(action);
        case 'undo':
          return undo();
        case 'redo':
          return redo();
        case 'delete':
          return deleteSelection(store);
        case 'duplicate':
          return duplicateSelection(store);
        case 'selectAll':
          return selectAll(store);
        case 'escape':
          routerRef.current?.cancel();
          return setSelection([]);
        case 'zoomIn':
          return camera.zoomIn();
        case 'zoomOut':
          return camera.zoomOut();
        case 'zoomReset':
          return camera.zoomTo(1);
        case 'zoomToFit':
          return camera.fitContent(scene);
        default:
          return assertNever(action);
      }
    };

    const onKeyDown = (event: KeyboardEvent) => {
      const root = rootRef.current;
      if (event.defaultPrevented || !root || !receivesKeyboard(root, event.target)) return;
      // On a focused button, these keys press it.
      const isOnButton = event.target instanceof HTMLButtonElement;
      if (isOnButton && (event.key === ' ' || event.key === 'Enter')) return;
      if (event.key === ' ') {
        event.preventDefault();
        routerRef.current?.setPanKey(true);
        return;
      }
      const action = matchShortcut(event);
      if (!action) return;
      event.preventDefault();
      run(action);
    };
    const releasePanKey = () => routerRef.current?.setPanKey(false);

    window.addEventListener('keydown', onKeyDown, { signal });
    window.addEventListener(
      'keyup',
      (event) => {
        if (event.key === ' ') releasePanKey();
      },
      { signal },
    );
    // The key may be released while another window has focus.
    window.addEventListener('blur', releasePanKey, { signal });
    return () => listeners.abort();
  }, [rootRef, routerRef, store, view, camera]);
}
