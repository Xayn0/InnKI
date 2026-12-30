import type { RefObject } from 'react';
import { pdfPages } from '../engine/displayList';
import type { CanvasViewProps } from '../components/CanvasView';
import type { CanvasContextValue } from './canvasContext';

export function attachReportCamera(
  { store, view }: CanvasContextValue,
  hasSavedCamera: boolean,
  onCameraChangeRef: RefObject<CanvasViewProps['onCameraChange']>,
): () => void {
  const isDraft = pdfPages(store.getState().scene).length === 0;
  if (!hasSavedCamera && isDraft) onCameraChangeRef.current?.(view.getState().camera);

  return view.subscribe((state, previous) => {
    if (state.camera !== previous.camera) onCameraChangeRef.current?.(state.camera);
  });
}
