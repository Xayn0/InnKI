import { useRef } from 'react';
import { useStore } from 'zustand';
import { useCanvas } from '../hooks/canvasContext';
import { useFollowView } from '../hooks/useFollowView';
import { worldToScreen } from '../model/camera';

/**
 * The top and left edge of the paper, and what lies beyond them. It covers the layers with the
 * content, so ink ends at the edge while it is being drawn, without any work for the pen.
 */
export function PaperEdges() {
  const { store, view } = useCanvas();
  const corner = useStore(store, (state) => state.paperCorner);
  const frameRef = useRef<HTMLDivElement>(null);

  useFollowView(() => {
    if (!corner || !frameRef.current) return;
    const { x, y } = worldToScreen(view.getState().camera, corner);
    // On whole pixels of the screen, like the canvases, so that the edges are sharp. Its lines lie
    // just outside of the paper, and of the view once the edges are out of sight.
    const place = (value: number) =>
      Math.round(Math.max(0, value) * devicePixelRatio) / devicePixelRatio - 1;
    frameRef.current.style.transform = `translate(${place(x)}px, ${place(y)}px)`;
  });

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
