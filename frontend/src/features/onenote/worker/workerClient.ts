/**
 * Main-thread driver for the OneNote Web Worker.
 *
 * Enforces a per-step watchdog timeout and supports immediate cancellation by calling
 * `worker.terminate()`, so a malicious or broken file can never hang the tab.
 */
import { ONENOTE_LIMITS } from '../model/limits';
import type {
  SourceKind,
  WorkerOutboundMessage,
  WorkerSectionError,
  WorkerSectionPayload,
  WorkerStartMessage,
} from './protocol';

export interface RunWorkerHandlers {
  onProgress: (
    phase: 'loading' | 'unpacking' | 'parsing',
    message: string,
    done: number,
    total: number,
  ) => void;
  onPlan: (totalSections: number, truncatedSections: number) => void;
  onSection: (payload: WorkerSectionPayload) => Promise<void>;
  onSectionError: (error: WorkerSectionError) => void;
  signal: AbortSignal;
}

/**
 * Parses `file` in a dedicated Web Worker and feeds sections sequentially to `handlers.onSection`.
 * Terminates the worker on completion, error, timeout, or abort.
 */
export async function runOneNoteWorker(
  file: File,
  kind: SourceKind,
  handlers: RunWorkerHandlers,
): Promise<void> {
  if (handlers.signal.aborted) throw new DOMException('Import cancelled', 'AbortError');
  const bytes = await file.arrayBuffer();
  if (handlers.signal.aborted) throw new DOMException('Import cancelled', 'AbortError');

  const worker = new Worker(new URL('./onenoteWorker.ts', import.meta.url), { type: 'module' });
  const baseUrl = new URL(import.meta.env.BASE_URL, document.baseURI).href;

  return new Promise<void>((resolve, reject) => {
    let settled = false;
    let watchdog: ReturnType<typeof setTimeout> | null = null;
    // Process sections sequentially so folders and drafts are created in exact original order.
    let chain = Promise.resolve();

    const cleanup = () => {
      if (watchdog !== null) {
        clearTimeout(watchdog);
        watchdog = null;
      }
      handlers.signal.removeEventListener('abort', onAbort);
      worker.terminate();
    };

    const fail = (error: unknown) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    };

    const succeed = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    };

    const resetWatchdog = () => {
      if (watchdog !== null) clearTimeout(watchdog);
      watchdog = setTimeout(() => {
        fail(
          new Error(
            'This file took too long to read and was stopped. Try exporting one section at a time.',
          ),
        );
      }, ONENOTE_LIMITS.workerStepTimeoutMs);
    };

    const onAbort = () => {
      fail(new DOMException('Import cancelled', 'AbortError'));
    };

    handlers.signal.addEventListener('abort', onAbort, { once: true });
    resetWatchdog();

    worker.addEventListener('error', (event) => {
      fail(new Error(event.message || 'The OneNote parser stopped unexpectedly.'));
    });

    worker.addEventListener('message', (event: MessageEvent<WorkerOutboundMessage>) => {
      if (settled) return;
      resetWatchdog();
      const msg = event.data;

      if (msg.type === 'progress') {
        handlers.onProgress(msg.phase, msg.message, msg.done, msg.total);
      } else if (msg.type === 'plan') {
        handlers.onPlan(msg.totalSections, msg.truncatedSections);
      } else if (msg.type === 'section') {
        chain = chain
          .then(() => {
            if (settled || handlers.signal.aborted) return;
            resetWatchdog();
            return handlers.onSection(msg);
          })
          .catch(fail);
      } else if (msg.type === 'section-error') {
        chain = chain.then(() => {
          if (!settled) handlers.onSectionError(msg);
        });
      } else if (msg.type === 'fatal') {
        chain = chain.then(() => fail(new Error(msg.message)));
      } else if (msg.type === 'done') {
        chain = chain.then(succeed, fail);
      }
    });

    const start: WorkerStartMessage = {
      type: 'start',
      baseUrl,
      fileName: file.name,
      kind,
      bytes,
    };
    worker.postMessage(start, [bytes]);
  });
}
