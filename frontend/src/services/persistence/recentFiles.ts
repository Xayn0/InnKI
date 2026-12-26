import { PersistenceError } from './errors';
import type { AssetStore } from './types';

const MAX_BYTES = 64 * 1024 * 1024;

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

async function hasFile(assets: AssetStore, id: string): Promise<boolean> {
  try {
    await assets.get(id);
    return true;
  } catch (error) {
    return !(error instanceof PersistenceError && error.code === 'not-found');
  }
}
