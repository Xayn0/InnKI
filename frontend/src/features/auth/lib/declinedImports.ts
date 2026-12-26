import { readStorage, writeStorage } from '@/shared/lib/storage';

const storageKey = (userId: string) => `innki.declined-imports.${userId}`;

export function getDeclinedImports(userId: string): Set<string> {
  try {
    const ids: unknown = JSON.parse(readStorage(storageKey(userId)) ?? '[]');
    return new Set(Array.isArray(ids) ? ids.map(String) : []);
  } catch {
    return new Set();
  }
}

export function declineImports(userId: string, documentIds: string[]): void {
  const ids = [...getDeclinedImports(userId), ...documentIds];
  writeStorage(storageKey(userId), JSON.stringify(ids));
}
