/**
 * Loads the Markdown and math renderers on demand, so that the app window and a blank page do not
 * have to wait for them.
 */
import { useSyncExternalStore } from 'react';

export type RichText = typeof import('./renderers');

let loaded: RichText | null = null;
let loading: Promise<RichText | null> | null = null;
const listeners = new Set<() => void>();

/**
 * Resolves to null if the renderers cannot be loaded, for example offline on the very first visit.
 * Everything then shows its source text. The next call tries again.
 */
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

/** The renderers if they are loaded already. */
export function getRichText(): RichText | null {
  return loaded;
}

/** The renderers, or null until they are loaded. Loads them if nobody has yet. */
export function useRichText(): RichText | null {
  return useSyncExternalStore(subscribe, getRichText);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  void loadRichText();
  return () => listeners.delete(listener);
}
