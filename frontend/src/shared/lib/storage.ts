/**
 * localStorage that never throws. Browsers can block it (private windows, strict settings) or run
 * out of space, and the app can live without anything that is stored through here.
 */
import { createJSONStorage } from 'zustand/middleware';

export function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeStorage(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Losing it is acceptable, see above.
  }
}

export function removeStorage(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // Blocked storage has nothing to remove.
  }
}

/** For stores that zustand persists. By itself it would throw, and the action behind the change stop. */
export const quietStorage = createJSONStorage(() => ({
  getItem: readStorage,
  setItem: writeStorage,
  removeItem: removeStorage,
}));
