import { useEffect, useState } from 'react';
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

export function useCooldown(seconds: number, startsNow: boolean) {
  const [remaining, setRemaining] = useState(startsNow ? seconds : 0);
  const isWaiting = remaining > 0;

  useEffect(() => {
    if (!isWaiting) return;
    const timer = setInterval(() => setRemaining((current) => current - 1), 1000);
    return () => clearInterval(timer);
  }, [isWaiting]);

  return { remaining, restart: () => setRemaining(seconds) };
}
