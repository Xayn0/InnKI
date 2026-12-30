import { useState, useSyncExternalStore } from 'react';
import { AuthFailure, type AuthFailureCode, failureMessage } from '../lib/authFailure';

export function useAuthAction() {
  const [isPending, setIsPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (action: () => Promise<void>): Promise<'done' | AuthFailureCode> => {
    setIsPending(true);
    setError(null);
    try {
      await action();
      return 'done';
    } catch (failure) {
      setError(failureMessage(failure));
      return failure instanceof AuthFailure ? failure.code : 'other';
    } finally {
      setIsPending(false);
    }
  };

  return { isPending, error, run };
}

function createCooldown(seconds: number, startsNow: boolean) {
  let remaining = startsNow ? seconds : 0;
  let timer: ReturnType<typeof setInterval> | null = null;
  const listeners = new Set<() => void>();

  const notify = () => {
    listeners.forEach((listener) => listener());
  };

  const stop = () => {
    if (timer === null) return;
    clearInterval(timer);
    timer = null;
  };

  const sync = () => {
    if (listeners.size === 0 || remaining <= 0) {
      stop();
      return;
    }
    if (timer !== null) return;
    timer = setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        remaining = 0;
        stop();
      }
      notify();
    }, 1000);
  };

  return {
    getSnapshot: () => remaining,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      sync();
      return () => {
        listeners.delete(listener);
        sync();
      };
    },
    restart: () => {
      remaining = seconds;
      sync();
      notify();
    },
  };
}

export function useCooldown(seconds: number, startsNow: boolean) {
  const [cooldown] = useState(() => createCooldown(seconds, startsNow));
  const remaining = useSyncExternalStore(cooldown.subscribe, cooldown.getSnapshot);
  return { remaining, restart: cooldown.restart };
}
