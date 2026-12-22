import { useEffect, useRef } from 'react';

/** Calls `onDone` after `duration` ms, not counting time spent paused. `duration` is read once. */
export function useCountdown(duration: number, paused: boolean, onDone: () => void) {
  const remaining = useRef(duration);

  useEffect(() => {
    // setTimeout fires immediately for Infinity, so "never" has to be handled here.
    if (paused || remaining.current === Infinity) return;
    const startedAt = Date.now();
    const timer = setTimeout(onDone, remaining.current);
    return () => {
      clearTimeout(timer);
      remaining.current -= Date.now() - startedAt;
    };
  }, [paused, onDone]);
}
