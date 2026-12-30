import { useCallback } from 'react';
import { useStore } from 'zustand';
import { useCanvas } from '../hooks/canvasContext';
import { useFollowView } from '../hooks/useFollowView';
import { worldToScreen } from '../model/camera';

export function PaperEdges() {
  const { store, view } = useCanvas();
  const corner = useStore(store, (state) => state.paperCorner);

  const follow = useCallback(
    (frame: HTMLDivElement) => {
      if (!corner) return;
      const { x, y } = worldToScreen(view.getState().camera, corner);

      const place = (value: number) =>
        Math.round(Math.max(0, value) * devicePixelRatio) / devicePixelRatio - 1;
      frame.style.transform = `translate(${place(x)}px, ${place(y)}px)`;
    },
    [view, corner],
  );
  const frameRef = useFollowView<HTMLDivElement>(follow);

  if (!corner) return null;
  return (
    <div
      ref={frameRef}
      aria-hidden
      className="pointer-events-none absolute top-0 left-0 h-[calc(100%+1px)] w-[calc(100%+1px)] border-t border-l border-border-strong"
    >
      <div className="absolute right-0 bottom-[calc(100%+1px)] h-full w-[200%] bg-surface-sidebar" />
      <div className="absolute -top-px right-[calc(100%+1px)] size-full bg-surface-sidebar" />
    </div>
  );
}
