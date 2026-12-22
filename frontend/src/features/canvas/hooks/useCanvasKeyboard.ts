import { useEffect, type RefObject } from 'react';
import { assertNever } from '@/shared/lib/assert';
import type { PointerRouter } from '../engine/input/PointerRouter';
import { receivesKeyboard } from '../state/keyboardFocus';
import { deleteSelection, duplicateSelection, selectAll } from '../state/selectionActions';
import { matchShortcut, type CanvasAction } from '../state/shortcuts';
import { useToolStore } from '../state/toolStore';
import type { CanvasContextValue } from './canvasContext';

/** Keyboard shortcuts of one canvas, and panning while the space bar is held. */
export function useCanvasKeyboard(
  rootRef: RefObject<HTMLElement | null>,
  routerRef: RefObject<PointerRouter | null>,
  { store, camera }: CanvasContextValue,
): void {
  useEffect(() => {
    const listeners = new AbortController();
    const { signal } = listeners;

    const run = (action: CanvasAction) => {
      const { undo, redo, scene, setSelection } = store.getState();
      switch (action.kind) {
        case 'tool':
          return useToolStore.getState().setTool(action.tool);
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
      if (event.key === ' ') {
        // On a focused button, space presses it.
        if (event.target instanceof HTMLButtonElement) return;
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
  }, [rootRef, routerRef, store, camera]);
}
