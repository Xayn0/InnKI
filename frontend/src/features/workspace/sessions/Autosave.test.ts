import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Autosave, type SaveStatus } from './Autosave';

/** A `save` whose promises are settled by the test. */
function setup() {
  const pending: Array<{ resolve: () => void; reject: (error: Error) => void }> = [];
  const save = vi.fn(
    () => new Promise<void>((resolve, reject) => pending.push({ resolve, reject })),
  );
  const statuses: SaveStatus[] = [];
  const autosave = new Autosave({
    pauseMs: 1500,
    save,
    onStatusChange: (status) => statuses.push(status),
  });

  const settle = async (outcome: 'success' | 'failure') => {
    const current = pending.shift();
    if (outcome === 'success') current?.resolve();
    else current?.reject(new Error('offline'));
    await vi.advanceTimersByTimeAsync(0);
  };
  return { autosave, save, statuses, settle };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('Autosave', () => {
  it('saves once after a pause', async () => {
    const { autosave, save, statuses, settle } = setup();
    autosave.contentChanged();
    vi.advanceTimersByTime(1000);
    autosave.contentChanged();
    vi.advanceTimersByTime(1400);
    expect(save).not.toHaveBeenCalled();
    vi.advanceTimersByTime(100);
    expect(save).toHaveBeenCalledTimes(1);
    await settle('success');
    expect(statuses).toEqual(['unsaved', 'saving', 'saved']);
  });

  it('does not wait forever for a pause', () => {
    const { autosave, save } = setup();
    for (let elapsed = 0; elapsed < 11_000; elapsed += 500) {
      autosave.contentChanged();
      vi.advanceTimersByTime(500);
    }
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('waits for the pen to rest, also when a save is overdue', () => {
    let isBusy = true;
    const save = vi.fn(async () => {});
    const autosave = new Autosave({
      pauseMs: 400,
      save,
      isBusy: () => isBusy,
      onStatusChange: () => {},
    });
    autosave.contentChanged();
    vi.advanceTimersByTime(12_000);
    expect(save).not.toHaveBeenCalled();
    isBusy = false;
    vi.advanceTimersByTime(100);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('never overlaps saves and picks up changes made during one', async () => {
    const { autosave, save, statuses, settle } = setup();
    autosave.contentChanged();
    vi.advanceTimersByTime(1500);
    autosave.contentChanged();
    vi.advanceTimersByTime(20_000);
    expect(save).toHaveBeenCalledTimes(1);

    await settle('success');
    expect(statuses.at(-1)).toBe('unsaved');
    vi.advanceTimersByTime(1500);
    expect(save).toHaveBeenCalledTimes(2);
    await settle('success');
    expect(statuses.at(-1)).toBe('saved');
  });

  it('retries a failed save until it succeeds', async () => {
    const { autosave, save, statuses, settle } = setup();
    autosave.contentChanged();
    vi.advanceTimersByTime(1500);
    await settle('failure');
    expect(statuses.at(-1)).toBe('failed');

    await vi.advanceTimersByTimeAsync(3000);
    expect(save).toHaveBeenCalledTimes(2);
    await settle('failure');
    await vi.advanceTimersByTimeAsync(5999);
    expect(save).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(save).toHaveBeenCalledTimes(3);
    await settle('success');
    expect(statuses.at(-1)).toBe('saved');
  });

  it('flush waits for the running save and then saves the rest', async () => {
    const { autosave, save, settle } = setup();
    autosave.contentChanged();
    vi.advanceTimersByTime(1500);
    autosave.contentChanged();

    const flushed = autosave.flush();
    expect(save).toHaveBeenCalledTimes(1);
    await settle('success');
    expect(save).toHaveBeenCalledTimes(2);
    await settle('success');
    await expect(flushed).resolves.toBe(true);
  });

  it('flush reports a failure', async () => {
    const { autosave, settle } = setup();
    autosave.contentChanged();
    const flushed = autosave.flush();
    await settle('failure');
    await expect(flushed).resolves.toBe(false);
  });

  it('stores view changes only on flush', async () => {
    const { autosave, save, settle } = setup();
    autosave.viewChanged();
    vi.advanceTimersByTime(20_000);
    expect(save).not.toHaveBeenCalled();
    const flushed = autosave.flush();
    await settle('success');
    await expect(flushed).resolves.toBe(true);
  });

  it('does nothing after it was stopped', async () => {
    const { autosave, save, statuses, settle } = setup();
    autosave.contentChanged();
    vi.advanceTimersByTime(1500);
    autosave.stop();
    await settle('failure');
    autosave.contentChanged();
    vi.advanceTimersByTime(20_000);
    expect(save).toHaveBeenCalledTimes(1);
    expect(statuses).toEqual(['unsaved', 'saving']);
  });
});
