import { createRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { mergeRefs } from './mergeRefs';

describe('mergeRefs', () => {
  it('assigns object refs, calls callback refs, and runs cleanups on teardown', () => {
    const objectRef = createRef<HTMLDivElement>();
    const cleanup = vi.fn();
    const callbackRef = vi.fn(() => cleanup);
    const plainCallbackRef = vi.fn();
    const node = document.createElement('div');

    const detach = mergeRefs(objectRef, undefined, callbackRef, plainCallbackRef)(node);

    expect(objectRef.current).toBe(node);
    expect(callbackRef).toHaveBeenCalledWith(node);
    expect(plainCallbackRef).toHaveBeenCalledWith(node);

    detach?.();

    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(plainCallbackRef).toHaveBeenCalledWith(null);
    expect(objectRef.current).toBeNull();
  });

  it('handles null nodes without throwing', () => {
    const objectRef = createRef<HTMLDivElement>();
    const callbackRef = vi.fn();
    const detach = mergeRefs(objectRef, callbackRef)(null);
    expect(objectRef.current).toBeNull();
    expect(callbackRef).toHaveBeenCalledWith(null);
    expect(() => detach?.()).not.toThrow();
  });
});
