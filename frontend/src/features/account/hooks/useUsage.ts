import { useState, useSyncExternalStore } from 'react';
import { AccountError, fetchUsage, type AccountUsage } from '../api/accountApi';

export type UsageState =
  | { status: 'loading' }
  | { status: 'ready'; usage: AccountUsage }
  | { status: 'failed'; message: string };

const LOADING: UsageState = { status: 'loading' };

function createUsageController() {
  let state: UsageState = LOADING;
  let generation = 0;
  const listeners = new Set<() => void>();

  const notify = () => {
    listeners.forEach((listener) => listener());
  };

  const start = () => {
    generation += 1;
    const current = generation;
    void loadUsage().then((next) => {
      if (current !== generation) return;
      state = next;
      notify();
    });
  };

  return {
    getSnapshot: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      if (listeners.size === 1) start();
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) generation += 1;
      };
    },
    reload: () => {
      state = LOADING;
      notify();
      start();
    },
  };
}

export function useUsage() {
  const [controller] = useState(createUsageController);
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  return { state, reload: controller.reload };
}

async function loadUsage(): Promise<UsageState> {
  try {
    return { status: 'ready', usage: await fetchUsage() };
  } catch (error) {
    const message = error instanceof AccountError ? error.message : 'Something went wrong.';
    return { status: 'failed', message };
  }
}
