import { expect, it, vi } from 'vitest';
import { registerRasterProvider } from '../engine/rasterProviders';
import { pageOf } from '../testing/fixtures';
import { waitForRasters } from './waitForRasters';

const page = pageOf('page', { x: 0, y: 0, width: 100, height: 100 });

it('stops waiting for a page as soon as it has failed', async () => {
  let hasFailed = false;
  const listeners = new Set<() => void>();
  registerRasterProvider('pdf-page', {
    getRaster: () => null,
    hasFailed: () => hasFailed,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  });
  const done = vi.fn();
  const waiting = waitForRasters([page], 1).then(done);
  await Promise.resolve();
  expect(done).not.toHaveBeenCalled();

  hasFailed = true;
  for (const listener of listeners) listener();
  await waiting;
  expect(done).toHaveBeenCalled();
  expect(listeners.size).toBe(0);

  // The next snapshot does not wait at all.
  await waitForRasters([page], 1);
});
