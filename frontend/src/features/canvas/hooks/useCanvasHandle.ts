import { useEffect, type RefObject } from 'react';
import { getCanvas, registerCanvas, subscribeToCanvasRegistry, type CanvasHandle } from '../api';
import { readableWorldRect, visibleWorldRect } from '../model/camera';
import { clipToPaper } from '../model/paper';
import { renderSnapshot } from '../snapshot/renderSnapshot';
import type { CanvasContextValue } from './canvasContext';

/** Offers this canvas to other features (AI, PDF) through the registry while it is mounted. */
export function useCanvasHandle(
  documentId: string,
  rootRef: RefObject<HTMLElement | null>,
  { store, view, camera }: CanvasContextValue,
): void {
  useEffect(() => {
    const handle: CanvasHandle = {
      documentId,
      getScene: () => store.getState().scene,
      getSelection: () => store.getState().selection,
      getViewportWorldRect: () => {
        const { camera: current, viewport } = view.getState();
        return visibleWorldRect(current, viewport);
      },
      getReadableWorldRect: () => {
        const { camera: current, viewport } = view.getState();
        return clipToPaper(readableWorldRect(current, viewport), store.getState().paperCorner);
      },
      getPaperCorner: () => store.getState().paperCorner,
      getZoom: () => view.getState().camera.zoom,
      resetZoom: () => camera.zoomTo(1),
      execute: (command) => store.getState().execute(command),
      setPreview: (items) => store.getState().setPreview(items),
      revealRect: (rect) => camera.reveal(rect),
      renderSnapshot: (region, options) => renderSnapshot(store.getState(), region, options),
      subscribe: (listener) => {
        const unsubscribeStore = store.subscribe((state, previous) => {
          if (state.scene !== previous.scene || state.selection !== previous.selection) listener();
        });
        const unsubscribeView = view.subscribe((state, previous) => {
          if (state.camera !== previous.camera || state.viewport !== previous.viewport) listener();
        });
        return () => {
          unsubscribeStore();
          unsubscribeView();
        };
      },
    };

    // The registry holds one canvas per document. When a document is open in both groups, the
    // view used last answers, and the remaining one takes over when the other closes.
    let unregister = registerCanvas(handle);
    const takeOver = () => {
      if (getCanvas(documentId) !== handle) unregister = registerCanvas(handle);
    };
    const unsubscribe = subscribeToCanvasRegistry(() => {
      if (!getCanvas(documentId)) takeOver();
    });
    const root = rootRef.current;
    root?.addEventListener('pointerdown', takeOver, { capture: true });
    return () => {
      root?.removeEventListener('pointerdown', takeOver, { capture: true });
      unsubscribe();
      unregister();
    };
  }, [documentId, rootRef, store, view, camera]);
}
