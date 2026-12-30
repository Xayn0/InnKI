import { useMemo, useSyncExternalStore } from 'react';
import { visibleWorldRect } from '../model/camera';
import { hasContentIn } from '../model/elements';
import type { SceneStore } from '../state/sceneStore';
import type { ViewStore } from '../state/viewStore';
import { useCanvas } from './canvasContext';

const REST_MS = 300;

function createOffContentStore(store: SceneStore, view: ViewStore) {
  let isOff = false;
  let timer = 0;
  const listeners = new Set<() => void>();

  const check = () => {
    const { scene } = store.getState();
    const { camera, viewport } = view.getState();
    const isEmpty = scene.order.length === 0;
    const next = !isEmpty && !hasContentIn(scene, visibleWorldRect(camera, viewport));
    if (next === isOff) return;
    isOff = next;
    listeners.forEach((listener) => listener());
  };

  const checkAtRest = () => {
    clearTimeout(timer);
    timer = window.setTimeout(check, REST_MS);
  };

  let unsubscribeView: (() => void) | null = null;
  let unsubscribeStore: (() => void) | null = null;

  return {
    getSnapshot: () => isOff,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      if (listeners.size === 1) {
        checkAtRest();
        unsubscribeView = view.subscribe((state, previous) => {
          if (state.camera !== previous.camera || state.viewport !== previous.viewport) {
            checkAtRest();
          }
        });
        unsubscribeStore = store.subscribe((state, previous) => {
          if (state.scene !== previous.scene) checkAtRest();
        });
      }
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) {
          clearTimeout(timer);
          unsubscribeView?.();
          unsubscribeStore?.();
          unsubscribeView = null;
          unsubscribeStore = null;
        }
      };
    },
  };
}

export function useIsOffContent(): boolean {
  const { store, view } = useCanvas();
  const offContent = useMemo(() => createOffContentStore(store, view), [store, view]);
  return useSyncExternalStore(offContent.subscribe, offContent.getSnapshot);
}
