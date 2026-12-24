import { useRef } from 'react';
import { useStore } from 'zustand';
import { useShallow } from 'zustand/shallow';
import { cn } from '@/shared/lib/cn';
import { isOnPage, pdfPages } from '../engine/displayList';
import { useCanvas } from '../hooks/canvasContext';
import { useFollowView } from '../hooks/useFollowView';
import { sceneElements } from '../model/elements';
import { rectCenter } from '../model/geometry';
import type { Camera, CanvasElement } from '../model/types';
import { ContentItem } from './ContentItem';
import type { ContentElement } from './ElementContent';

/** How long after the last zoom step the layer is redrawn sharply. */
const SETTLE_MS = 150;

/**
 * Everything rendered as HTML: blocks, typed text and the notes of AI marks. The layer as a whole
 * follows the camera through its transform, so panning never renders React.
 */
export function ContentLayer() {
  const { store, view } = useCanvas();
  const layerRef = useRef<HTMLDivElement>(null);
  const shownCamera = useRef<Camera | null>(null);
  const settleTimer = useRef(0);

  const elements = useStore(
    store,
    useShallow((state) => sceneElements(state.scene).filter(isContent)),
  );
  const ghosts = useStore(
    store,
    useShallow((state) => state.preview.flatMap((item) => item.elements).filter(isContent)),
  );
  const pages = useStore(
    store,
    useShallow((state) => pdfPages(state.scene)),
  );

  useFollowView(() => {
    const layer = layerRef.current;
    const { camera } = view.getState();
    if (!layer || camera === shownCamera.current) return;
    shownCamera.current = camera;
    const { x, y, zoom } = camera;
    layer.style.transform = `translate(${-x * zoom}px, ${-y * zoom}px) scale(${zoom})`;
    // As its own compositor layer the content moves cheaply but is only scaled as a bitmap, so
    // the hint is dropped once the camera rests and the text becomes sharp again.
    layer.style.willChange = 'transform';
    clearTimeout(settleTimer.current);
    settleTimer.current = window.setTimeout(() => {
      layer.style.willChange = '';
    }, SETTLE_MS);
  });

  return (
    <div
      ref={layerRef}
      className={cn(
        'pointer-events-none absolute top-0 left-0 origin-top-left',
        // Blocks and notes have the color of the paper, which the renderer paints darker here.
        pages.length > 0 && '[--paper:var(--surface-sidebar)]',
      )}
    >
      {elements.map((element) => (
        <ContentItem
          key={element.id}
          element={element}
          onPage={isOnPage(pages, rectCenter(element))}
        />
      ))}
      {ghosts.map((element) => (
        <ContentItem
          key={element.id}
          element={element}
          onPage={isOnPage(pages, rectCenter(element))}
          ghost
        />
      ))}
    </div>
  );
}

function isContent(element: CanvasElement): element is ContentElement {
  return (
    element.type === 'block' ||
    element.type === 'text' ||
    (element.type === 'annotation' && element.note !== undefined)
  );
}
