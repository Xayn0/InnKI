import { useLayoutEffect, type RefObject } from 'react';
import { EDGE_MOVED } from '../api';
import { homeCamera, resizeCamera } from '../model/homeCamera';
import { keepOnPaper } from '../model/paper';
import { paperOf } from '../state/sceneStore';
import type { CanvasContextValue } from './canvasContext';

export function useViewport(
  rootRef: RefObject<HTMLElement | null>,
  { store, view, camera: controller }: CanvasContextValue,
  hasSavedCamera: boolean,
): void {
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const measure = () => {
      const viewport = { width: root.clientWidth, height: root.clientHeight };
      const { camera, viewport: previous } = view.getState();

      if (viewport.width === 0 || viewport.height === 0) return;
      const state = store.getState();
      if (previous.width > 0) {
        view.setState({ viewport, camera: resizeCamera(camera, state.scene, previous, viewport) });
      } else {
        const home = hasSavedCamera
          ? keepOnPaper(camera, paperOf(state), viewport)
          : homeCamera(state.scene, viewport, state.paperCorner);
        view.setState({ viewport, camera: home });
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    const onEdgeMoved = ({ detail }: CustomEvent<number>) => controller.followEdge(detail);
    root.addEventListener(EDGE_MOVED, onEdgeMoved);
    return () => {
      observer.disconnect();
      root.removeEventListener(EDGE_MOVED, onEdgeMoved);
    };
  }, [rootRef, view, store, controller, hasSavedCamera]);
}
