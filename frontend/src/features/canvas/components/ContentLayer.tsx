import { useCallback, useRef } from 'react';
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

const SETTLE_MS = 150;

export function ContentLayer() {
  const { store, view } = useCanvas();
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

  const follow = useCallback(
    (layer: HTMLDivElement) => {
      const { camera } = view.getState();
      if (camera === shownCamera.current) return;
      shownCamera.current = camera;
      const { x, y, zoom } = camera;
      layer.style.transform = `translate(${-x * zoom}px, ${-y * zoom}px) scale(${zoom})`;

      layer.style.willChange = 'transform';
      clearTimeout(settleTimer.current);
      settleTimer.current = window.setTimeout(() => {
        layer.style.willChange = '';
      }, SETTLE_MS);
    },
    [view],
  );
  const clearSettle = useCallback(() => clearTimeout(settleTimer.current), []);
  const layerRef = useFollowView<HTMLDivElement>(follow, clearSettle);

  return (
    <div
      ref={layerRef}
      className={cn(
        'pointer-events-none absolute top-0 left-0 origin-top-left',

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
