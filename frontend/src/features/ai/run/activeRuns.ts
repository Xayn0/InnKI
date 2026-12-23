/** The runs in progress, to stop them. Each conversation has at most one. */
const controllers = new Map<string, AbortController>();

export function startRun(documentId: string, threadId: string): AbortController {
  const controller = new AbortController();
  controllers.set(keyOf(documentId, threadId), controller);
  return controller;
}

export function endRun(documentId: string, threadId: string): void {
  controllers.delete(keyOf(documentId, threadId));
}

export function stopRun(documentId: string, threadId: string): void {
  controllers.get(keyOf(documentId, threadId))?.abort();
}

function keyOf(documentId: string, threadId: string): string {
  return `${documentId}/${threadId}`;
}
