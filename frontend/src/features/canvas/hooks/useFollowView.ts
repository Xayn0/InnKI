import { useCallback, type RefCallback } from 'react';
import type { ViewState } from '../state/viewStore';
import { useCanvas } from './canvasContext';

export function useFollowView<T extends HTMLElement | SVGSVGElement>(
  update: (node: T) => void,
  cleanup?: () => void,
): RefCallback<T> {
  const { store, view } = useCanvas();

  return useCallback(
    (node: T | null) => {
      if (!node) return;
      update(node);
      let frame = 0;
      const schedule = () => {
        if (frame !== 0) return;
        frame = requestAnimationFrame(() => {
          frame = 0;
          update(node);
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
        cleanup?.();
      };
    },
    [store, view, update, cleanup],
  );
}

function movesContent(state: ViewState, previous: ViewState): boolean {
  return (
    state.camera !== previous.camera ||
    state.viewport !== previous.viewport ||
    isShownInHtml(state) ||
    isShownInHtml(previous)
  );
}

function isShownInHtml({ interaction }: ViewState): boolean {
  return (
    interaction.kind === 'lassoing' ||
    interaction.kind === 'moving' ||
    interaction.kind === 'resizing'
  );
}
