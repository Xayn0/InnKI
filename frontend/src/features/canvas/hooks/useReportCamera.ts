import { useEffect } from 'react';
import { pdfPages } from '../engine/displayList';
import type { Camera } from '../model/types';
import type { CanvasViewProps } from '../components/CanvasView';
import type { CanvasContextValue } from './canvasContext';

/** Tells the owner of the document where the user looks, so that it opens there the next time. */
export function useReportCamera(
  { store, view }: CanvasContextValue,
  initialCamera: Camera | null,
  onCameraChange: CanvasViewProps['onCameraChange'],
): void {
  useEffect(() => {
    // Fitting a draft again would move the drawing, because it has grown in the meantime. A PDF
    // always fits the same way, and each pane fits it to its own width.
    const isDraft = pdfPages(store.getState().scene).length === 0;
    if (initialCamera === null && isDraft) onCameraChange?.(view.getState().camera);

    return view.subscribe((state, previous) => {
      if (state.camera !== previous.camera) onCameraChange?.(state.camera);
    });
  }, [store, view, initialCamera, onCameraChange]);
}
