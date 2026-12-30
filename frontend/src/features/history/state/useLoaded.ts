import { useCallback, useState, useSyncExternalStore } from 'react';
import { load, LOADING, type LoadState } from '../model/loadState';

function createLoader<T>() {
  let answer: { request: () => Promise<T>; state: LoadState<T> } | undefined;
  let generation = 0;
  const listeners = new Set<() => void>();

  const notify = () => {
    listeners.forEach((listener) => listener());
  };

  return {
    getSnapshot: () => answer,
    subscribe: (request: () => Promise<T>, attempt: number) => {
      return (listener: () => void) => {
        const trigger = attempt >= 0;
        listeners.add(listener);
        generation += 1;
        const current = generation;
        if (trigger) {
          void load(request).then((state) => {
            if (current !== generation) return;
            answer = { request, state };
            notify();
          });
        }
        return () => {
          listeners.delete(listener);
          generation += 1;
        };
      };
    },
    prepareReload: () => {
      if (answer?.state.status !== 'ready') {
        answer = undefined;
        notify();
      }
    },
  };
}

export function useLoaded<T>(request: () => Promise<T>): {
  state: LoadState<T>;
  reload: () => void;
} {
  const [loader] = useState(createLoader<T>);
  const [attempt, setAttempt] = useState(0);
  const subscribe = useCallback(
    (onChange: () => void) => loader.subscribe(request, attempt)(onChange),
    [loader, request, attempt],
  );
  const answer = useSyncExternalStore(subscribe, loader.getSnapshot);

  const reload = useCallback(() => {
    loader.prepareReload();
    setAttempt((count) => count + 1);
  }, [loader]);

  return { state: answer?.request === request ? answer.state : LOADING, reload };
}
