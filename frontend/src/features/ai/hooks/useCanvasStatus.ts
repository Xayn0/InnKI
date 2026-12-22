import { useCallback, useSyncExternalStore } from 'react';
import { getCanvas } from '@/features/canvas';
import { followCanvas } from '../run/followCanvas';

export type CanvasStatus = 'closed' | 'empty' | 'selection' | 'content';

/** What there is to ask about on a document's canvas. Re-renders only when that changes. */
export function useCanvasStatus(documentId: string): CanvasStatus {
  const subscribe = useCallback(
    (onChange: () => void) => followCanvas(documentId, onChange),
    [documentId],
  );
  return useSyncExternalStore(subscribe, () => {
    const canvas = getCanvas(documentId);
    if (!canvas) return 'closed';
    if (canvas.getSelection().length > 0) return 'selection';
    return canvas.getScene().order.length > 0 ? 'content' : 'empty';
  });
}
