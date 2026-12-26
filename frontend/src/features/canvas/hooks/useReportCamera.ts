import { useEffect } from 'react';
import { pdfPages } from '../engine/displayList';
import type { Camera } from '../model/types';
import type { CanvasViewProps } from '../components/CanvasView';
import type { CanvasContextValue } from './canvasContext';

export function useReportCamera(
  { store, view }: CanvasContextValue,
  initialCamera: Camera | null,
  onCameraChange: CanvasViewProps['onCameraChange'],
): void {
  useEffect(() => {
    const isDraft = pdfPages(store.getState().scene).length === 0;
    if (initialCamera === null && isDraft) onCameraChange?.(view.getState().camera);

    return view.subscribe((state, previous) => {
      if (state.camera !== previous.camera) onCameraChange?.(state.camera);
    });
  }, [store, view, initialCamera, onCameraChange]);
}
