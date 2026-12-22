import { useRef, type ReactNode } from 'react';
import type { PreviewItem } from '../api';
import { useCanvas } from '../hooks/canvasContext';
import { useFollowView } from '../hooks/useFollowView';
import { placePreviewActions } from '../layout/chromePlacement';
import { worldRectToScreen } from '../model/camera';
import { pickElements } from '../model/elements';
import { rectUnion } from '../model/geometry';

interface PreviewActionsAnchorProps {
  item: PreviewItem;
  children: ReactNode;
}

/** Keeps its children at the top-right of a proposal, at constant size on screen. */
export function PreviewActionsAnchor({ item, children }: PreviewActionsAnchorProps) {
  const { store, view } = useCanvas();
  const ref = useRef<HTMLDivElement>(null);

  useFollowView(() => {
    const node = ref.current;
    if (!node) return;
    const { camera, viewport } = view.getState();
    // A proposal that only erases has no content of its own; it belongs to what it erases.
    const subjects =
      item.elements.length > 0
        ? item.elements
        : pickElements(store.getState().scene, item.replacesIds);
    const bounds = rectUnion(subjects);
    const size = { width: node.offsetWidth, height: node.offsetHeight };
    const position =
      bounds && placePreviewActions(worldRectToScreen(camera, bounds), size, viewport);
    node.style.visibility = position ? 'visible' : 'hidden';
    if (position) node.style.transform = `translate(${position.x}px, ${position.y}px)`;
  });

  return (
    <div ref={ref} className="absolute top-0 left-0 w-max">
      {children}
    </div>
  );
}
