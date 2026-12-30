import { useSyncExternalStore } from 'react';

const SECOND = 1000;
const MINUTE = 60 * SECOND;

function createClock(ms: number) {
  let cached: Date | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  const listeners = new Set<() => void>();

  const getSnapshot = () => {
    if (cached === null) cached = new Date();
    return cached;
  };

  return {
    getSnapshot,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      if (timer === null) {
        cached = new Date();
        timer = setInterval(() => {
          cached = new Date();
          listeners.forEach((notify) => notify());
        }, ms);
      }
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) {
          if (timer !== null) {
            clearInterval(timer);
            timer = null;
          }
          cached = null;
        }
      };
    },
  };
}

const secondClock = createClock(SECOND);
const minuteClock = createClock(MINUTE);

export function useNow(every: 'second' | 'minute' = 'minute'): Date {
  const clock = every === 'second' ? secondClock : minuteClock;
  return useSyncExternalStore(clock.subscribe, clock.getSnapshot, clock.getSnapshot);
}
