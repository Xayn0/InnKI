/** AssetStore for guests: files live in this browser's IndexedDB. */
import { PersistenceError } from '../errors';
import type { AssetStore } from '../types';
import type { DatabaseProvider } from './database';

export class LocalAssetStore implements AssetStore {
  private readonly database: DatabaseProvider;

  constructor(database: DatabaseProvider) {
    this.database = database;
  }

  async put(file: Blob, options: { contentType: string; id?: string }): Promise<string> {
    const id = options.id ?? crypto.randomUUID();
    const bytes = await file.arrayBuffer();
    const db = await this.database();
    await db.put('assets', { id, contentType: options.contentType, bytes });
    return id;
  }

  async get(assetId: string): Promise<Blob> {
    const db = await this.database();
    const asset = await db.get('assets', assetId);
    if (!asset) throw new PersistenceError('not-found', 'This file is no longer available.');
    return new Blob([asset.bytes], { type: asset.contentType });
  }

  async delete(assetId: string): Promise<void> {
    const db = await this.database();
    await db.delete('assets', assetId);
  }
}
