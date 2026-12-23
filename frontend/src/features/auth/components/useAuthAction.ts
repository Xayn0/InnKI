/** Runs an action of the auth store and holds what a form shows about it. */
import { useState } from 'react';
import { AuthFailure, failureMessage, type AuthFailureCode } from '../lib/authFailure';

export function useAuthAction() {
  const [isPending, setIsPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** Never rejects. Says how it went, for the failures that need more than a message. */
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
