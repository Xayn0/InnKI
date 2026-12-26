import { useSyncExternalStore } from 'react';

export type RichText = typeof import('./renderers');

let loaded: RichText | null = null;
let loading: Promise<RichText | null> | null = null;
const listeners = new Set<() => void>();

export function loadRichText(): Promise<RichText | null> {
  loading ??= import('./renderers').then(
    (module) => {
      loaded = module;
      for (const listener of listeners) listener();
      return module;
    },
    () => {
      loading = null;
      return null;
    },
  );
  return loading;
}

export function getRichText(): RichText | null {
  return loaded;
}

export function useRichText(): RichText | null {
  return useSyncExternalStore(subscribe, getRichText);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  void loadRichText();
  return () => listeners.delete(listener);
}
