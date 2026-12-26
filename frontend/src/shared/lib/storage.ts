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
  } catch {}
}

export function removeStorage(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {}
}

export function readTabStorage(key: string): string | null {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeTabStorage(key: string, value: string): void {
  try {
    sessionStorage.setItem(key, value);
  } catch {}
}

export const quietStorage = createJSONStorage(() => ({
  getItem: readStorage,
  setItem: writeStorage,
  removeItem: removeStorage,
}));
