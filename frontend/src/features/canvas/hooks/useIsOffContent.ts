import { useEffect, useState } from 'react';
import { visibleWorldRect } from '../model/camera';
import { hasContentIn } from '../model/elements';
import { useCanvas } from './canvasContext';

const REST_MS = 300;

export function useIsOffContent(): boolean {
  const { store, view } = useCanvas();
  const [isOff, setIsOff] = useState(false);

  useEffect(() => {
    let timer = 0;
    const check = () => {
      const { scene } = store.getState();
      const { camera, viewport } = view.getState();
      const isEmpty = scene.order.length === 0;
      setIsOff(!isEmpty && !hasContentIn(scene, visibleWorldRect(camera, viewport)));
    };
    const checkAtRest = () => {
      clearTimeout(timer);
      timer = window.setTimeout(check, REST_MS);
    };
    checkAtRest();
    const unsubscribeView = view.subscribe((state, previous) => {
      if (state.camera !== previous.camera || state.viewport !== previous.viewport) checkAtRest();
    });
    const unsubscribeStore = store.subscribe((state, previous) => {
      if (state.scene !== previous.scene) checkAtRest();
    });
    return () => {
      clearTimeout(timer);
      unsubscribeView();
      unsubscribeStore();
    };
  }, [store, view]);

  return isOff;
}
