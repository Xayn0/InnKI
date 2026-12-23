/**
 * The files that this page has shown last. When a document is deleted in another window, or its
 * account is left, its files cannot be loaded any more. A copy of the document or a copied picture
 * still needs them.
 */
import { PersistenceError } from './errors';
import type { AssetStore } from './types';

/** Room for at least one file of the maximum size, which is 50 MB. */
const MAX_BYTES = 64 * 1024 * 1024;

/** Least recently used first. */
const recent = new Map<string, Blob>();

export function rememberFile(assetId: string, file: Blob): void {
  recent.delete(assetId);
  recent.set(assetId, file);
  let bytes = [...recent.values()].reduce((sum, { size }) => sum + size, 0);
  for (const [id, { size }] of recent) {
    if (bytes <= MAX_BYTES) return;
    recent.delete(id);
    bytes -= size;
  }
}

/**
 * Makes sure that `target` has the files, by storing those that are gone once more. `source` is where
 * they were before. Returns the ids of files that nobody has any more: the rest of a document is worth
 * keeping without them.
 */
export async function ensureFiles(
  assetIds: readonly string[],
  target: AssetStore,
  source?: AssetStore,
): Promise<string[]> {
  const missing: string[] = [];
  for (const id of assetIds) {
    if (await hasFile(target, id)) continue;
    const file = recent.get(id) ?? (await source?.get(id).catch(() => null));
    if (file) await target.put(file, { id, contentType: file.type });
    else missing.push(id);
  }
  return missing;
}

/** Also true when the store cannot be asked right now. Files rarely go away. */
async function hasFile(assets: AssetStore, id: string): Promise<boolean> {
  try {
    await assets.get(id);
    return true;
  } catch (error) {
    return !(error instanceof PersistenceError && error.code === 'not-found');
  }
}
