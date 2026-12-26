import { ONENOTE_LIMITS, type SourceKind } from '../model/oneNoteHelpers';
import type { ReadingMessage, StartMessage, WorkerMessage } from './protocol';

const TIMEOUT_MESSAGE =
  'This file took too long to read and was stopped. Try exporting one section at a time.';

export async function* readInWorker(
  file: File,
  kind: SourceKind,
  signal: AbortSignal,
): AsyncGenerator<ReadingMessage> {
  const bytes = await file.arrayBuffer();
  const worker = new Worker(new URL('./onenoteWorker.ts', import.meta.url), { type: 'module' });
  const inbox: WorkerMessage[] = [];
  worker.addEventListener('message', ({ data }: MessageEvent<WorkerMessage>) => inbox.push(data));
  worker.addEventListener('error', ({ message }) => {
    const reason = message || 'The OneNote parser stopped unexpectedly.';
    inbox.push({ type: 'failed', reason });
  });

  try {
    const start: StartMessage = {
      kind,
      fileName: file.name,
      bytes,
      baseUrl: new URL(import.meta.env.BASE_URL, document.baseURI).href,
    };
    worker.postMessage(start, [bytes]);
    for (;;) {
      signal.throwIfAborted();
      const message = inbox.shift();
      if (!message) await nextNews(worker, signal);
      else if (message.type === 'done') return;
      else if (message.type === 'failed') throw new Error(message.reason);
      else yield message;
    }
  } finally {
    worker.terminate();
  }
}

async function nextNews(worker: Worker, signal: AbortSignal): Promise<void> {
  const listening = new AbortController();
  const options = { signal: listening.signal };
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    await new Promise<void>((resolve, reject) => {
      worker.addEventListener('message', () => resolve(), options);
      worker.addEventListener('error', () => resolve(), options);
      signal.addEventListener('abort', () => resolve(), options);
      timeout = setTimeout(
        () => reject(new Error(TIMEOUT_MESSAGE)),
        ONENOTE_LIMITS.workerStepTimeoutMs,
      );
    });
  } finally {
    clearTimeout(timeout);
    listening.abort();
  }
}
