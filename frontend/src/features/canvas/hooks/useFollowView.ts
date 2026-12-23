import { useEffectEvent, useLayoutEffect } from 'react';
import type { ViewState } from '../state/viewStore';
import { useCanvas } from './canvasContext';

/**
 * Keeps DOM nodes in step with the camera and with drags without re-rendering: `update` writes styles
 * through refs. It runs after every render, and once per frame while the view or scene changes, in
 * the same frame as the canvases.
 *
 * Writing and erasing do not count. They happen on the canvases alone, and the pen reports hundreds
 * of positions per second.
 */
export function useFollowView(update: () => void): void {
  const { store, view } = useCanvas();
  const onChange = useEffectEvent(update);

  useLayoutEffect(() => onChange());

  useLayoutEffect(() => {
    let frame = 0;
    const schedule = () => {
      if (frame !== 0) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        onChange();
      });
    };
    const unsubscribeView = view.subscribe((state, previous) => {
      if (movesContent(state, previous)) schedule();
    });
    const unsubscribeStore = store.subscribe(schedule);
    return () => {
      cancelAnimationFrame(frame);
      unsubscribeView();
      unsubscribeStore();
    };
  }, [store, view]);
}

function movesContent(state: ViewState, previous: ViewState): boolean {
  return (
    state.camera !== previous.camera ||
    state.viewport !== previous.viewport ||
    isShownInHtml(state) ||
    isShownInHtml(previous)
  );
}

/** The lasso and a selection being dragged. */
function isShownInHtml({ interaction }: ViewState): boolean {
  return interaction.kind === 'lassoing' || interaction.kind === 'moving';
}
