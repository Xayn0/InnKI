/**
 * Remembers which local documents a user chose not to import, so the offer is made only once.
 * Documents created afterwards are offered again.
 */

const storageKey = (userId: string) => `innki.declined-imports.${userId}`;

export function getDeclinedImports(userId: string): Set<string> {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(storageKey(userId)) ?? '[]');
    return new Set(Array.isArray(ids) ? ids.map(String) : []);
  } catch {
    // Storage is blocked or damaged. Asking once more is harmless.
    return new Set();
  }
}

export function declineImports(userId: string, documentIds: string[]): void {
  const ids = [...getDeclinedImports(userId), ...documentIds];
  try {
    localStorage.setItem(storageKey(userId), JSON.stringify(ids));
  } catch {
    // Storage is blocked or full. The offer then comes back at the next start.
  }
}
