import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { noteWriting, pauseInWriting } from './writing';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

it('lets work go on only between two words', async () => {
  const work = vi.fn();
  noteWriting();
  void pauseInWriting().then(work);
  await vi.advanceTimersByTimeAsync(150);
  noteWriting();
  await vi.advanceTimersByTimeAsync(150);
  expect(work).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(100);
  expect(work).toHaveBeenCalled();
});
