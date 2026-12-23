/** Tells other features that the assistant has put something on a canvas (Observer). */
type Listener = (documentId: string) => void;

const listeners = new Set<Listener>();

/** Called for every new change, also for one that is accepted at once. Returns a way to stop. */
export function onChangePlaced(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function announceChange(documentId: string): void {
  for (const listener of listeners) listener(documentId);
}
