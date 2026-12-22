import { getCanvas, subscribeToCanvasRegistry } from '@/features/canvas';

/**
 * Calls `onChange` whenever the canvas of a document changes, including when its view opens,
 * closes or is replaced by another one. Returns an unsubscribe function.
 */
export function followCanvas(documentId: string, onChange: () => void): () => void {
  let unsubscribe = getCanvas(documentId)?.subscribe(onChange);
  const stopFollowing = subscribeToCanvasRegistry(() => {
    unsubscribe?.();
    unsubscribe = getCanvas(documentId)?.subscribe(onChange);
    onChange();
  });
  return () => {
    unsubscribe?.();
    stopFollowing();
  };
}
