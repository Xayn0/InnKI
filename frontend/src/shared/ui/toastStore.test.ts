import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toast, useToastStore } from './toastStore';

const toasts = () => useToastStore.getState().toasts;
const messages = () => toasts().map((t) => t.message);

describe('toast store', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    useToastStore.setState({ toasts: [] });
  });
  afterEach(() => vi.useRealTimers());

  it('adds toasts in order with their tone', () => {
    toast.success('Saved');
    toast.error('Upload failed');
    expect(toasts().map((t) => [t.tone, t.message])).toEqual([
      ['success', 'Saved'],
      ['error', 'Upload failed'],
    ]);
  });

  it('keeps errors and actionable toasts longer than plain confirmations', () => {
    toast.success('Saved');
    toast.error('Upload failed');
    toast.info('Draft deleted', { action: { label: 'Undo', onClick: () => {} } });
    expect(toasts().map((t) => t.duration)).toEqual([4000, 8000, 8000]);
  });

  it('drops the oldest toast beyond three', () => {
    for (const message of ['a', 'b', 'c', 'd']) toast.info(message);
    expect(messages()).toEqual(['b', 'c', 'd']);
  });

  it('replaces a toast that reuses an id', () => {
    toast.error('Could not save', { id: 'autosave' });
    toast.success('Saved', { id: 'autosave' });
    expect(messages()).toEqual(['Saved']);
  });

  it('marks a dismissed toast as closing, then removes it', () => {
    const id = toast.info('Hello');
    toast.dismiss(id);
    expect(toasts()[0]?.closing).toBe(true);
    vi.runAllTimers();
    expect(toasts()).toEqual([]);
  });

  it('keeps a toast that is shown again while its predecessor is closing', () => {
    toast.info('Connecting', { id: 'connection' });
    toast.dismiss('connection');
    toast.success('Connected', { id: 'connection' });
    vi.runAllTimers();
    expect(messages()).toEqual(['Connected']);
  });
});
