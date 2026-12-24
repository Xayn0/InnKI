/** AssetStore for guests: files live in this browser's IndexedDB. */
import { PersistenceError } from '../errors';
import { discardAssets, unusedAssetIds, type AssetReferences } from '../lib/assetReferences';
import { rememberFile } from '../recentFiles';
import type { AssetStore } from '../types';
import type { DatabaseProvider } from './database';
import type { HistoryDatabaseProvider } from './historyDatabase';

export class LocalAssetStore implements AssetStore {
  private readonly database: DatabaseProvider;
  private readonly historyDatabase: HistoryDatabaseProvider;

  constructor(database: DatabaseProvider, historyDatabase: HistoryDatabaseProvider) {
    this.database = database;
    this.historyDatabase = historyDatabase;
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
    const file = new Blob([asset.bytes], { type: asset.contentType });
    rememberFile(assetId, file);
    return file;
  }

  async delete(assetId: string): Promise<void> {
    const db = await this.database();
    await db.delete('assets', assetId);
  }

  /**
   * Deletes the files of documents and versions that are gone, except for those that another one still
   * uses. When that cannot be found out, all of them stay.
   */
  async deleteUnused(gone: AssetReferences[]): Promise<void> {
    if (gone.length === 0) return;
    const remaining = await this.listReferences().catch(() => null);
    if (remaining) await discardAssets(this, unusedAssetIds(gone, remaining));
  }

  private async listReferences(): Promise<AssetReferences[]> {
    const [db, history] = await Promise.all([this.database(), this.historyDatabase()]);
    const references = await Promise.all([
      db.getAll('documents'),
      history.getAll('versions'),
      history.getAll('deletedDocuments'),
    ]);
    return references.flat();
  }
}
