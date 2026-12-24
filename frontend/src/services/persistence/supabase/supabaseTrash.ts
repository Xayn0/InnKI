/**
 * TrashRepository for signed-in users (Repository pattern). Functions of the database move the rows, so
 * that contents need not travel through the browser, and nothing is ever moved by half. They are in
 * supabase/migrations/20261224000000_add_version_history_and_trash.sql.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { discardAssets, referencedAssetIds } from '../lib/assetReferences';
import { isExpired, RETENTION_MS } from '../lib/retention';
import type { TrashRepository } from '../types';
import type { Database } from './database.types';
import { throwIfFailed, unwrap } from './errors';
import { fetchAllPages } from './fetchAllPages';
import {
  ASSET_REFERENCE_COLUMNS,
  DELETED_DOCUMENT_COLUMNS,
  DELETED_FOLDER_COLUMNS,
  toAssetReferences,
  toDeletedDocument,
  toDeletedFolder,
  toSceneAssetIds,
} from './rows';
import type { SupabaseAssetStore } from './SupabaseAssetStore';

export function createSupabaseTrash(
  client: SupabaseClient<Database>,
  assets: SupabaseAssetStore,
): TrashRepository {
  /** Null stands for everything. */
  async function purge(item: string | null): Promise<void> {
    // The database refuses to delete the files that something else still uses.
    await discardAssets(assets, unwrap(await client.rpc('delete_from_trash', { item })));
  }

  async function listUsedFiles(): Promise<Set<string>> {
    const [documents, deletedDocuments, versions] = await Promise.all([
      fetchAllPages((from, to) =>
        client.from('documents').select(ASSET_REFERENCE_COLUMNS).order('id').range(from, to),
      ),
      fetchAllPages((from, to) =>
        client
          .from('deleted_documents')
          .select('asset_id, scene_asset_ids')
          .order('id')
          .range(from, to),
      ),
      fetchAllPages((from, to) =>
        client.from('document_versions').select('scene_asset_ids').order('id').range(from, to),
      ),
    ]);
    return new Set([
      ...[...documents, ...deletedDocuments].map(toAssetReferences).flatMap(referencedAssetIds),
      ...versions.flatMap(toSceneAssetIds),
    ]);
  }

  return {
    async listDeleted() {
      const [folders, documents] = await Promise.all([
        fetchAllPages((from, to) =>
          client.from('deleted_folders').select(DELETED_FOLDER_COLUMNS).order('id').range(from, to),
        ),
        fetchAllPages((from, to) =>
          client
            .from('deleted_documents')
            .select(DELETED_DOCUMENT_COLUMNS)
            .order('id')
            .range(from, to),
        ),
      ]);
      const isKept = ({ deletedAt }: { deletedAt: string }) => !isExpired(deletedAt, Date.now());
      return {
        folders: folders.map(toDeletedFolder).filter(isKept),
        documents: documents.map(toDeletedDocument).filter(isKept),
      };
    },

    async trashDocument(id) {
      throwIfFailed(await client.rpc('move_to_trash', { item: id }));
    },

    async trashFolder(id) {
      throwIfFailed(await client.rpc('move_to_trash', { item: id }));
    },

    async restoreDeleted(id) {
      return unwrap(await client.rpc('restore_from_trash', { item: id }));
    },

    purgeDeleted: purge,

    emptyDeleted: () => purge(null),

    /**
     * The database removes expired rows every night, but cannot delete files. A file that nothing uses can
     * also belong to a picture in a note on another device (deviceNotes.ts), so it gets 30 days, too.
     */
    async purgeExpired() {
      const old = await assets.listOlderThan(Date.now() - RETENTION_MS);
      if (old.length === 0) return;
      const used = await listUsedFiles();
      await discardAssets(
        assets,
        old.filter((id) => !used.has(id)),
      );
    },
  };
}
