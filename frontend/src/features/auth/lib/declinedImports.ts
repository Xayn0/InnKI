/**
 * Remembers which local documents a user chose not to import, so the offer is made only once.
 * Documents created afterwards are offered again. Without storage, the offer comes back at the next
 * start, which is harmless.
 */
import { readStorage, writeStorage } from '@/shared/lib/storage';

const storageKey = (userId: string) => `innki.declined-imports.${userId}`;

export function getDeclinedImports(userId: string): Set<string> {
  try {
    const ids: unknown = JSON.parse(readStorage(storageKey(userId)) ?? '[]');
    return new Set(Array.isArray(ids) ? ids.map(String) : []);
  } catch {
    // Damaged. Asking once more does no harm.
    return new Set();
  }
}

export function declineImports(userId: string, documentIds: string[]): void {
  const ids = [...getDeclinedImports(userId), ...documentIds];
  writeStorage(storageKey(userId), JSON.stringify(ids));
}
