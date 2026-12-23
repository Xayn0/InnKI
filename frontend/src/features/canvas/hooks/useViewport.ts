import { useLayoutEffect, type RefObject } from 'react';
import { homeCamera, resizeCamera } from '../model/homeCamera';
import type { SceneStore } from '../state/sceneStore';
import type { ViewStore } from '../state/viewStore';

/**
 * Tracks the size of the canvas in the view store. Without a saved camera, the first layout also
 * decides where to look, because fitting content needs to know the size.
 */
export function useViewport(
  rootRef: RefObject<HTMLElement | null>,
  view: ViewStore,
  store: SceneStore,
  hasSavedCamera: boolean,
): void {
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const measure = () => {
      const viewport = { width: root.clientWidth, height: root.clientHeight };
      const { camera, viewport: previous } = view.getState();
      // Hidden, e.g. in an inactive tab: keep the last known size.
      if (viewport.width === 0 || viewport.height === 0) return;
      const { scene } = store.getState();
      if (previous.width > 0) {
        view.setState({ viewport, camera: resizeCamera(camera, scene, previous, viewport) });
      } else {
        view.setState({ viewport, camera: hasSavedCamera ? camera : homeCamera(scene, viewport) });
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    return () => observer.disconnect();
  }, [rootRef, view, store, hasSavedCamera]);
}
