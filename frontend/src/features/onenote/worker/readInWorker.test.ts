import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ONENOTE_LIMITS } from '../model/limits';
import type { WorkerMessage } from './protocol';
import { readInWorker } from './readInWorker';

class FakeWorker extends EventTarget {
  postMessage = vi.fn();
  terminate = vi.fn();

  send(...messages: WorkerMessage[]): void {
    for (const data of messages) this.dispatchEvent(new MessageEvent('message', { data }));
  }
}

const NEWS: WorkerMessage = { type: 'unreadable-section', isEncrypted: false };

let worker: FakeWorker;
let importing: AbortController;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('Worker', function createWorker() {
    worker = new FakeWorker();
    return worker;
  });
  importing = new AbortController();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Reads everything, and spends `storingMs` on each message. */
async function start(storingMs = 0) {
  const file = Object.assign(new File([], 'a.one'), {
    arrayBuffer: async () => new ArrayBuffer(1),
  });
  const received: WorkerMessage[] = [];
  const reading = (async () => {
    for await (const message of readInWorker(file, 'one', importing.signal)) {
      received.push(message);
      await new Promise((resolve) => setTimeout(resolve, storingMs));
    }
  })();
  // Handled here, so that a test may look at it later.
  reading.catch(() => {});
  await vi.advanceTimersByTimeAsync(0);
  return { reading, received };
}

it('hands over all messages and ends the worker', async () => {
  const { reading, received } = await start();
  worker.send(NEWS, NEWS, { type: 'done' });
  await vi.runAllTimersAsync();
  await reading;
  expect(received).toEqual([NEWS, NEWS]);
  expect(worker.terminate).toHaveBeenCalled();
});

it('gives up on a worker that is silent for too long', async () => {
  const { reading } = await start();
  await vi.advanceTimersByTimeAsync(ONENOTE_LIMITS.workerStepTimeoutMs);
  await expect(reading).rejects.toThrow('took too long');
  expect(worker.terminate).toHaveBeenCalled();
});

it('lets the app take as long as it needs to store what was read', async () => {
  const { reading, received } = await start(2 * ONENOTE_LIMITS.workerStepTimeoutMs);
  worker.send(NEWS, NEWS, { type: 'done' });
  await vi.runAllTimersAsync();
  await reading;
  expect(received).toHaveLength(2);
});

it('says why the file could not be read', async () => {
  const { reading } = await start();
  worker.send({ type: 'failed', reason: 'No sections' });
  await expect(reading).rejects.toThrow('No sections');

  const { reading: another } = await start();
  worker.dispatchEvent(new ErrorEvent('error', { message: 'out of memory' }));
  await expect(another).rejects.toThrow('out of memory');
});

it('stops when it is cancelled, also while the worker is busy', async () => {
  const { reading, received } = await start();
  importing.abort();
  await expect(reading).rejects.toMatchObject({ name: 'AbortError' });
  expect(received).toEqual([]);
  expect(worker.terminate).toHaveBeenCalled();
});
