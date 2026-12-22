import { useEffectEvent, useLayoutEffect } from 'react';
import { useCanvas } from './canvasContext';

/**
 * Keeps DOM nodes in step with the camera and with drags without re-rendering: `update` runs
 * after every render and on every change of the view or scene, and writes styles through refs.
 */
export function useFollowView(update: () => void): void {
  const { store, view } = useCanvas();
  const onChange = useEffectEvent(update);

  useLayoutEffect(() => onChange());

  useLayoutEffect(() => {
    const unsubscribeView = view.subscribe(() => onChange());
    const unsubscribeStore = store.subscribe(() => onChange());
    return () => {
      unsubscribeView();
      unsubscribeStore();
    };
  }, [store, view]);
}
