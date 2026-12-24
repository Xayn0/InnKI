import { useCallback, useEffect, useState } from 'react';
import { load, LOADING, type LoadState } from '../model/loadState';

/**
 * Loads something as soon as the component appears, and again when `request` is another function. It is
 * kept in the component, so nothing of it stays in memory once that is gone.
 */
export function useLoaded<T>(request: () => Promise<T>): {
  state: LoadState<T>;
  reload: () => void;
} {
  const [answer, setAnswer] = useState<{ request: typeof request; state: LoadState<T> }>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let isCurrent = true;
    void load(request).then((state) => {
      if (isCurrent) setAnswer({ request, state });
    });
    return () => {
      isCurrent = false;
    };
  }, [request, attempt]);

  /** What is there stays until the new answer is. */
  const reload = useCallback(() => {
    setAnswer((current) => (current?.state.status === 'ready' ? current : undefined));
    setAttempt((count) => count + 1);
  }, []);

  return { state: answer?.request === request ? answer.state : LOADING, reload };
}
