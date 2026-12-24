/** VersionRepository for signed-in users (Repository pattern), on the table `document_versions`. */
import type { SupabaseClient } from '@supabase/supabase-js';
import { nextTask } from '@/shared/lib/nextTask';
import { PersistenceError } from '../errors';
import { discardAssets } from '../lib/assetReferences';
import { hashIfNew, versionsToKeep } from '../lib/versionRules';
import type { AssetStore, DocumentVersionMeta, VersionRepository } from '../types';
import type { Database } from './database.types';
import { throwIfFailed, unwrap } from './errors';
import {
  fromSceneJson,
  toSceneAssetIds,
  toVersionInsert,
  toVersionMeta,
  VERSION_META_COLUMNS,
} from './rows';

export function createSupabaseVersions(
  client: SupabaseClient<Database>,
  userId: string,
  assets: AssetStore,
): VersionRepository {
  /** An account has at most 500 versions, so they all fit into one response. */
  async function versionsOf(documentId: string): Promise<DocumentVersionMeta[]> {
    const response = await client
      .from('document_versions')
      .select(VERSION_META_COLUMNS)
      .eq('document_id', documentId);
    return unwrap(response).map(toVersionMeta);
  }

  async function removeVersions(ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    const response = await client
      .from('document_versions')
      .delete()
      .in('id', ids)
      .select('scene_asset_ids');
    // The database refuses to delete the files that something else still uses.
    await discardAssets(assets, unwrap(response).flatMap(toSceneAssetIds));
  }

  return {
    async listVersions(documentId) {
      return versionsToKeep(await versionsOf(documentId), Date.now());
    },

    async loadVersion(versionId) {
      const response = await client
        .from('document_versions')
        .select(`${VERSION_META_COLUMNS}, scene`)
        .eq('id', versionId);
      const [row] = unwrap(response);
      if (!row) throw new PersistenceError('not-found', 'This version is no longer available.');
      return { ...toVersionMeta(row), scene: fromSceneJson(row.scene) };
    },

    async saveVersion(version, pause = nextTask) {
      const existing = await versionsOf(version.documentId);
      const kept = versionsToKeep(existing, Date.now());
      const sceneHash = await hashIfNew(version, kept, Date.now(), pause);
      if (!sceneHash) return;

      const row = { ...toVersionInsert(version, sceneHash), owner_id: userId };
      const response = await client.from('document_versions').upsert(row, {
        // Another window can have stored the same state in the meantime.
        onConflict: 'owner_id,document_id,scene_hash',
        ignoreDuplicates: true,
      });
      throwIfFailed(response);
      const thinnedOut = existing.filter((old) => !kept.includes(old));
      await removeVersions(thinnedOut.map(({ id }) => id));
    },

    async deleteVersion(versionId) {
      await removeVersions([versionId]);
    },

    async deleteDocumentVersions(documentId) {
      await removeVersions((await versionsOf(documentId)).map(({ id }) => id));
    },
  };
}
