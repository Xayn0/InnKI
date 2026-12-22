import { type RefObject, useLayoutEffect } from 'react';

/**
 * Grows a textarea with its text in browsers without CSS `field-sizing: content`
 * (older iPadOS, Firefox). Elsewhere the CSS does the work and this hook does nothing.
 */
export function useAutosizeFallback(ref: RefObject<HTMLTextAreaElement | null>, value: unknown) {
  useLayoutEffect(() => {
    const field = ref.current;
    if (!field || supportsFieldSizing()) return;

    const resize = () => {
      field.style.height = 'auto';
      const borders = field.offsetHeight - field.clientHeight;
      field.style.height = `${field.scrollHeight + borders}px`;
    };
    resize();
    field.addEventListener('input', resize);
    return () => field.removeEventListener('input', resize);
    // `value` re-runs the measurement when a controlled field changes from outside, e.g. on send.
  }, [ref, value]);
}

function supportsFieldSizing(): boolean {
  return typeof CSS !== 'undefined' && CSS.supports('field-sizing', 'content');
}
