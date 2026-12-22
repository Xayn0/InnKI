/**
 * localStorage that never throws. Browsers can block it (private windows, strict settings) or run
 * out of space, and everything stored through here is a preference the app can live without.
 */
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
    // Losing a preference is acceptable, see above.
  }
}
