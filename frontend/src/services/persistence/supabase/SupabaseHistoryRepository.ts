/**
 * HistoryRepository for signed-in users (Repository pattern), backed by `document_versions`,
 * `deleted_folders` and `deleted_documents` in Supabase Postgres. Row-level security limits every
 * query to the caller's rows, and database triggers enforce account caps by thinning oldest rows.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { PersistenceError } from '../errors';
import {
  discardAssets,
  referencedAssetIds,
  unusedAssetIds,
  type AssetReferences,
} from '../lib/assetReferences';
import { parentsFirst, subtreeIds } from '../lib/folderTree';
import { sceneHash } from '../lib/sceneHash';
import {
  isAutoVersionDue,
  isExpired,
  RETENTION_MS,
  selectVersionsToKeep,
} from '../lib/versionRetention';
import type {
  DeletedDocumentRecord,
  DeletedItems,
  DocumentMeta,
  DocumentVersion,
  DocumentVersionMeta,
  FolderRecord,
  HistoryRepository,
  VersionReason,
} from '../types';
import type { Database, Tables, TablesInsert } from './database.types';
import { isUniqueViolation, unwrap } from './errors';
import { fetchAllPages } from './fetchAllPages';
import {
  ASSET_REFERENCE_COLUMNS,
  DELETED_DOCUMENT_ASSET_COLUMNS,
  DELETED_DOCUMENT_FULL_COLUMNS,
  DELETED_DOCUMENT_META_COLUMNS,
  DELETED_FOLDER_COLUMNS,
  DOCUMENT_FULL_COLUMNS,
  toAssetReferences,
  toDeletedDocument,
  toDeletedDocumentMeta,
  toDeletedFolder,
  toSceneAssetReferences,
  toSceneJson,
  toVersion,
  toVersionMeta,
  VERSION_ASSET_COLUMNS,
  VERSION_FULL_COLUMNS,
  VERSION_META_COLUMNS,
} from './rows';
import type { SupabaseAssetStore } from './SupabaseAssetStore';
import type { SupabaseWorkspaceRepository } from './SupabaseWorkspaceRepository';

type Client = SupabaseClient<Database>;
type VersionAssetRow = Pick<
  Tables<'document_versions'>,
  'id' | 'document_id' | 'saved_at' | 'scene_asset_ids'
>;
type DeletedDocAssetRow = Pick<
  Tables<'deleted_documents'>,
  'id' | 'root_folder_id' | 'asset_id' | 'scene_asset_ids' | 'deleted_at'
>;

/**
 * Storage files newer than this are skipped during orphan cleanup. A picture can be stored although the
 * page closed before its document was saved. It is then only in a note on that device, which nobody
 * knows of here, until the device is back.
 */
const ORPHAN_GRACE_MS = RETENTION_MS;

export class SupabaseHistoryRepository implements HistoryRepository {
  private readonly client: Client;
  private readonly userId: string;
  private readonly workspace: SupabaseWorkspaceRepository;
  private readonly assets: SupabaseAssetStore;
  private readonly now: () => number;

  constructor(
    client: Client,
    userId: string,
    workspace: SupabaseWorkspaceRepository,
    assets: SupabaseAssetStore,
    now: () => number = () => Date.now(),
  ) {
    this.client = client;
    this.userId = userId;
    this.workspace = workspace;
    this.assets = assets;
    this.now = now;
  }

  /**
   * Asset references held by version history and Recently deleted.
   * Returns `[]` when the tables do not exist yet (unmigrated DB), and `null` on transient errors
   * so the caller fails safe and does not discard files prematurely.
   */
  async listAssetReferences(): Promise<AssetReferences[] | null> {
    try {
      const [versions, deletedDocs] = await Promise.all([
        this.listVersionAssets(),
        this.listDeletedDocAssets(),
      ]);
      return [...versions.map(toSceneAssetReferences), ...deletedDocs.map(toAssetReferences)];
    } catch (error) {
      if (error instanceof PersistenceError && error.code === 'unavailable') return [];
      return null;
    }
  }

  async listVersions(documentId: string): Promise<DocumentVersionMeta[]> {
    const rows = await fetchAllPages((from, to) =>
      this.client
        .from('document_versions')
        .select(VERSION_META_COLUMNS)
        .eq('document_id', documentId)
        .order('saved_at', { ascending: false })
        .order('id', { ascending: false })
        .range(from, to),
    );
    const { keep } = selectVersionsToKeep(rows.map(toVersionMeta), this.now());
    return keep;
  }

  async loadVersion(versionId: string): Promise<DocumentVersion> {
    const response = await this.client
      .from('document_versions')
      .select(VERSION_FULL_COLUMNS)
      .eq('id', versionId);
    const [row] = unwrap(response);
    if (!row || isExpired(row.saved_at, this.now())) {
      throw new PersistenceError('not-found', 'This version is no longer available.');
    }
    return toVersion(row);
  }

  async saveVersion(input: {
    documentId: string;
    reason: VersionReason;
    scene: DocumentVersion['scene'];
  }): Promise<DocumentVersionMeta | null> {
    const nowMs = this.now();
    const hash = await sceneHash(input.scene);
    const existingRows = await fetchAllPages((from, to) =>
      this.client
        .from('document_versions')
        .select(`${VERSION_META_COLUMNS}, scene_asset_ids`)
        .eq('document_id', input.documentId)
        .order('saved_at', { ascending: false })
        .order('id', { ascending: false })
        .range(from, to),
    );
    const existing = existingRows.map((row) => ({
      ...toVersionMeta(row),
      assets: toSceneAssetReferences(row),
    }));
    const active = existing.filter((version) => !isExpired(version.savedAt, nowMs));

    if (active.some((version) => version.sceneHash === hash)) return null;
    if (input.reason === 'auto' && !isAutoVersionDue(active[0]?.savedAt ?? null, nowMs)) {
      return null;
    }

    await this.requireOwner();
    const insertResponse = await this.client
      .from('document_versions')
      .insert({
        document_id: input.documentId,
        reason: input.reason,
        scene: toSceneJson(input.scene),
        scene_hash: hash,
      })
      .select(VERSION_META_COLUMNS)
      .single();
    if (isUniqueViolation(insertResponse.error)) return null;
    const inserted = toVersionMeta(unwrap(insertResponse));

    const { remove } = selectVersionsToKeep([inserted, ...existing], nowMs);
    if (remove.length > 0) {
      const removeIds = remove.map(({ id }) => id);
      await this.deleteVersionRows(removeIds);
      const removedAssets = existing
        .filter((version) => removeIds.includes(version.id))
        .map((version) => version.assets);
      if (removedAssets.length > 0) await this.discardUnused(removedAssets);
    }
    return inserted;
  }

  async deleteVersion(versionId: string): Promise<void> {
    const response = await this.client
      .from('document_versions')
      .select('id, scene_asset_ids')
      .eq('id', versionId);
    const [row] = unwrap(response);
    if (!row) return;
    unwrap(await this.client.from('document_versions').delete().eq('id', versionId).select('id'));
    await this.discardUnused([toSceneAssetReferences(row)]);
  }

  async deleteDocumentVersions(documentId: string): Promise<void> {
    const rows = await fetchAllPages((from, to) =>
      this.client
        .from('document_versions')
        .select('id, scene_asset_ids')
        .eq('document_id', documentId)
        .order('id')
        .range(from, to),
    );
    if (rows.length === 0) return;
    unwrap(
      await this.client
        .from('document_versions')
        .delete()
        .eq('document_id', documentId)
        .select('id'),
    );
    await this.discardUnused(rows.map(toSceneAssetReferences));
  }

  async listDeleted(): Promise<DeletedItems> {
    const nowMs = this.now();
    const [folderRows, docRows] = await Promise.all([
      fetchAllPages((from, to) =>
        this.client
          .from('deleted_folders')
          .select(DELETED_FOLDER_COLUMNS)
          .order('deleted_at', { ascending: false })
          .order('id', { ascending: false })
          .range(from, to),
      ),
      fetchAllPages((from, to) =>
        this.client
          .from('deleted_documents')
          .select(DELETED_DOCUMENT_META_COLUMNS)
          .order('deleted_at', { ascending: false })
          .order('id', { ascending: false })
          .range(from, to),
      ),
    ]);
    return {
      folders: folderRows.map(toDeletedFolder).filter((item) => !isExpired(item.deletedAt, nowMs)),
      documents: docRows
        .map(toDeletedDocumentMeta)
        .filter((item) => !isExpired(item.deletedAt, nowMs)),
    };
  }

  async loadDeletedDocument(id: string): Promise<DeletedDocumentRecord> {
    const response = await this.client
      .from('deleted_documents')
      .select(DELETED_DOCUMENT_FULL_COLUMNS)
      .eq('id', id);
    const [row] = unwrap(response);
    if (!row || isExpired(row.deleted_at, this.now())) {
      throw new PersistenceError('not-found', 'This deleted document is no longer available.');
    }
    return toDeletedDocument(row);
  }

  async trashDocument(id: string): Promise<void> {
    const response = await this.client.from('documents').select(DOCUMENT_FULL_COLUMNS).eq('id', id);
    const [doc] = unwrap(response);
    if (!doc) throw new PersistenceError('not-found', 'This document no longer exists.');

    const trashed: TablesInsert<'deleted_documents'> = {
      id: doc.id,
      folder_id: doc.folder_id,
      root_folder_id: null,
      kind: doc.kind,
      title: doc.title,
      content: doc.content,
      asset_id: doc.asset_id,
      page_count: doc.page_count,
      created_at: doc.created_at,
      updated_at: doc.updated_at,
    };
    await this.requireOwner();
    const inserted = await this.client.from('deleted_documents').insert(trashed).select('id');
    if (inserted.error && !isUniqueViolation(inserted.error)) unwrap(inserted);

    try {
      await this.workspace.deleteDocument(id);
    } catch (error) {
      await this.client.from('deleted_documents').delete().eq('id', id).select('id');
      throw error;
    }
  }

  async trashFolder(id: string): Promise<string[]> {
    const folders = await this.workspace.listFolders();
    const folderIds = subtreeIds(folders, id);
    const toTrashFolders = folders.filter((folder) => folderIds.has(folder.id));
    if (toTrashFolders.length === 0) return [];

    const folderIdList = [...folderIds];
    const docRows = await fetchAllPages((from, to) =>
      this.client
        .from('documents')
        .select(DOCUMENT_FULL_COLUMNS)
        .in('folder_id', folderIdList)
        .order('id')
        .range(from, to),
    );

    const folderInserts: TablesInsert<'deleted_folders'>[] = toTrashFolders.map((folder) => ({
      id: folder.id,
      parent_id: folder.parentId,
      root_folder_id: id,
      name: folder.name,
      created_at: folder.createdAt,
      updated_at: folder.updatedAt,
    }));
    const docInserts: TablesInsert<'deleted_documents'>[] = docRows.map((doc) => ({
      id: doc.id,
      folder_id: doc.folder_id,
      root_folder_id: id,
      kind: doc.kind,
      title: doc.title,
      content: doc.content,
      asset_id: doc.asset_id,
      page_count: doc.page_count,
      created_at: doc.created_at,
      updated_at: doc.updated_at,
    }));

    // Remove any stale rows with the same ids before inserting (e.g. after an interrupted deletion).
    const trashFolderIds = folderInserts.map((row) => row.id);
    const trashDocIds = docInserts.map((row) => row.id);
    await this.requireOwner();
    if (trashFolderIds.length > 0) {
      await this.client.from('deleted_folders').delete().in('id', trashFolderIds);
      unwrap(await this.client.from('deleted_folders').insert(folderInserts).select('id'));
    }
    if (trashDocIds.length > 0) {
      await this.client.from('deleted_documents').delete().in('id', trashDocIds);
      try {
        unwrap(await this.client.from('deleted_documents').insert(docInserts).select('id'));
      } catch (error) {
        await this.client.from('deleted_folders').delete().in('id', trashFolderIds);
        throw error;
      }
    }

    try {
      await this.workspace.deleteFolder(id);
    } catch (error) {
      if (trashDocIds.length > 0) {
        await this.client.from('deleted_documents').delete().in('id', trashDocIds);
      }
      if (trashFolderIds.length > 0) {
        await this.client.from('deleted_folders').delete().in('id', trashFolderIds);
      }
      throw error;
    }
    return trashDocIds;
  }

  async restoreDocument(id: string): Promise<DocumentMeta> {
    const record = await this.loadDeletedDocument(id);
    const [folders, existingDocs] = await Promise.all([
      this.workspace.listFolders(),
      this.workspace.listDocuments(),
    ]);
    const folderIds = new Set(folders.map((folder) => folder.id));
    const existingDocIds = new Set(existingDocs.map((doc) => doc.id));
    const folderId =
      record.folderId !== null && folderIds.has(record.folderId) ? record.folderId : null;
    const targetId = existingDocIds.has(record.id) ? crypto.randomUUID() : record.id;

    const restored = await this.workspace.createDocument({
      id: targetId,
      kind: record.kind,
      title: record.title,
      folderId,
      assetId: record.assetId,
      pageCount: record.pageCount,
      content: record.content,
    });
    unwrap(await this.client.from('deleted_documents').delete().eq('id', id).select('id'));
    return restored;
  }

  async restoreFolder(
    rootFolderId: string,
  ): Promise<{ folders: FolderRecord[]; documents: DocumentMeta[] }> {
    const nowMs = this.now();
    const [folderRows, docRows] = await Promise.all([
      fetchAllPages((from, to) =>
        this.client
          .from('deleted_folders')
          .select(DELETED_FOLDER_COLUMNS)
          .eq('root_folder_id', rootFolderId)
          .order('id')
          .range(from, to),
      ),
      fetchAllPages((from, to) =>
        this.client
          .from('deleted_documents')
          .select(DELETED_DOCUMENT_FULL_COLUMNS)
          .eq('root_folder_id', rootFolderId)
          .order('id')
          .range(from, to),
      ),
    ]);
    const folders = folderRows
      .map(toDeletedFolder)
      .filter((item) => !isExpired(item.deletedAt, nowMs));
    const docs = docRows.map(toDeletedDocument).filter((item) => !isExpired(item.deletedAt, nowMs));
    if (folders.length === 0) {
      throw new PersistenceError('not-found', 'This deleted folder is no longer available.');
    }

    const [liveFolders, liveDocs] = await Promise.all([
      this.workspace.listFolders(),
      this.workspace.listDocuments(),
    ]);
    const liveFolderIds = new Set(liveFolders.map((folder) => folder.id));
    const liveDocIds = new Set(liveDocs.map((doc) => doc.id));
    const idMap = new Map<string, string>();
    const restoredFolders: FolderRecord[] = [];
    const restoredFolderTrashIds: string[] = [];

    for (const folder of parentsFirst(folders)) {
      const parentId =
        folder.id === rootFolderId
          ? folder.parentId !== null && liveFolderIds.has(folder.parentId)
            ? folder.parentId
            : null
          : folder.parentId !== null
            ? (idMap.get(folder.parentId) ??
              (liveFolderIds.has(folder.parentId) ? folder.parentId : null))
            : null;
      const targetId = liveFolderIds.has(folder.id) ? crypto.randomUUID() : folder.id;
      const created = await this.workspace.createFolder({
        id: targetId,
        name: folder.name,
        parentId,
      });
      idMap.set(folder.id, created.id);
      liveFolderIds.add(created.id);
      restoredFolders.push(created);
      restoredFolderTrashIds.push(folder.id);
    }

    const restoredDocs: DocumentMeta[] = [];
    const restoredDocTrashIds: string[] = [];
    for (const doc of docs) {
      const folderId =
        doc.folderId !== null
          ? (idMap.get(doc.folderId) ?? (liveFolderIds.has(doc.folderId) ? doc.folderId : null))
          : null;
      const targetId = liveDocIds.has(doc.id) ? crypto.randomUUID() : doc.id;
      const created = await this.workspace.createDocument({
        id: targetId,
        kind: doc.kind,
        title: doc.title,
        folderId,
        assetId: doc.assetId,
        pageCount: doc.pageCount,
        content: doc.content,
      });
      liveDocIds.add(created.id);
      restoredDocs.push(created);
      restoredDocTrashIds.push(doc.id);
    }

    if (restoredDocTrashIds.length > 0) {
      unwrap(
        await this.client
          .from('deleted_documents')
          .delete()
          .in('id', restoredDocTrashIds)
          .select('id'),
      );
    }
    if (restoredFolderTrashIds.length > 0) {
      unwrap(
        await this.client
          .from('deleted_folders')
          .delete()
          .in('id', restoredFolderTrashIds)
          .select('id'),
      );
    }
    return { folders: restoredFolders, documents: restoredDocs };
  }

  async purgeDeletedDocument(id: string): Promise<void> {
    const [docResponse, versionRows] = await Promise.all([
      this.client.from('deleted_documents').select(DELETED_DOCUMENT_ASSET_COLUMNS).eq('id', id),
      fetchAllPages((from, to) =>
        this.client
          .from('document_versions')
          .select('id, scene_asset_ids')
          .eq('document_id', id)
          .order('id')
          .range(from, to),
      ),
    ]);
    const [doc] = unwrap(docResponse);
    unwrap(await this.client.from('deleted_documents').delete().eq('id', id).select('id'));
    if (versionRows.length > 0) {
      unwrap(
        await this.client.from('document_versions').delete().eq('document_id', id).select('id'),
      );
    }
    const removed: AssetReferences[] = [
      ...(doc ? [toAssetReferences(doc)] : []),
      ...versionRows.map(toSceneAssetReferences),
    ];
    if (removed.length > 0) await this.discardUnused(removed);
  }

  async purgeDeletedFolder(rootFolderId: string): Promise<void> {
    const docRows = await fetchAllPages((from, to) =>
      this.client
        .from('deleted_documents')
        .select(DELETED_DOCUMENT_ASSET_COLUMNS)
        .eq('root_folder_id', rootFolderId)
        .order('id')
        .range(from, to),
    );
    const docIds = docRows.map((row) => row.id);
    const versionRows =
      docIds.length > 0
        ? await fetchAllPages((from, to) =>
            this.client
              .from('document_versions')
              .select('id, scene_asset_ids')
              .in('document_id', docIds)
              .order('id')
              .range(from, to),
          )
        : [];

    unwrap(
      await this.client
        .from('deleted_documents')
        .delete()
        .eq('root_folder_id', rootFolderId)
        .select('id'),
    );
    unwrap(
      await this.client
        .from('deleted_folders')
        .delete()
        .eq('root_folder_id', rootFolderId)
        .select('id'),
    );
    if (docIds.length > 0) {
      unwrap(
        await this.client.from('document_versions').delete().in('document_id', docIds).select('id'),
      );
    }

    const removed: AssetReferences[] = [
      ...docRows.map(toAssetReferences),
      ...versionRows.map(toSceneAssetReferences),
    ];
    if (removed.length > 0) await this.discardUnused(removed);
  }

  async emptyDeleted(): Promise<void> {
    const docRows = await this.listDeletedDocAssets();
    const docIds = docRows.map((row) => row.id);
    const versionRows =
      docIds.length > 0
        ? await fetchAllPages((from, to) =>
            this.client
              .from('document_versions')
              .select('id, scene_asset_ids')
              .in('document_id', docIds)
              .order('id')
              .range(from, to),
          )
        : [];

    if (docIds.length > 0) {
      unwrap(await this.client.from('deleted_documents').delete().in('id', docIds).select('id'));
      unwrap(
        await this.client.from('document_versions').delete().in('document_id', docIds).select('id'),
      );
    }
    const folderRows = await fetchAllPages((from, to) =>
      this.client.from('deleted_folders').select('id').order('id').range(from, to),
    );
    if (folderRows.length > 0) {
      unwrap(
        await this.client
          .from('deleted_folders')
          .delete()
          .in(
            'id',
            folderRows.map((row) => row.id),
          )
          .select('id'),
      );
    }

    const removed: AssetReferences[] = [
      ...docRows.map(toAssetReferences),
      ...versionRows.map(toSceneAssetReferences),
    ];
    if (removed.length > 0) await this.discardUnused(removed);
  }

  async purgeExpired(): Promise<void> {
    const nowMs = this.now();
    const cutoff = new Date(nowMs - RETENTION_MS).toISOString();
    const [expiredDocs, expiredVersions, expiredFolders] = await Promise.all([
      fetchAllPages((from, to) =>
        this.client
          .from('deleted_documents')
          .select(DELETED_DOCUMENT_ASSET_COLUMNS)
          .lt('deleted_at', cutoff)
          .order('id')
          .range(from, to),
      ),
      fetchAllPages((from, to) =>
        this.client
          .from('document_versions')
          .select(VERSION_ASSET_COLUMNS)
          .lt('saved_at', cutoff)
          .order('id')
          .range(from, to),
      ),
      fetchAllPages((from, to) =>
        this.client
          .from('deleted_folders')
          .select('id')
          .lt('deleted_at', cutoff)
          .order('id')
          .range(from, to),
      ),
    ]);

    if (expiredDocs.length > 0) {
      unwrap(
        await this.client
          .from('deleted_documents')
          .delete()
          .in(
            'id',
            expiredDocs.map((row) => row.id),
          )
          .select('id'),
      );
    }
    if (expiredFolders.length > 0) {
      unwrap(
        await this.client
          .from('deleted_folders')
          .delete()
          .in(
            'id',
            expiredFolders.map((row) => row.id),
          )
          .select('id'),
      );
    }
    if (expiredVersions.length > 0) {
      await this.deleteVersionRows(expiredVersions.map((row) => row.id));
    }

    const removed: AssetReferences[] = [
      ...expiredDocs.map(toAssetReferences),
      ...expiredVersions.map(toSceneAssetReferences),
    ];
    if (removed.length > 0) await this.discardUnused(removed);

    // Also sweep storage files whose database rows were already removed by the nightly cron job.
    await this.sweepOrphanedStorageFiles(nowMs).catch(() => {});
  }

  /**
   * The database gives new rows to whoever is signed in by now. Unlike documents, these cannot say whose
   * they are, so ask before writing what was read or drawn earlier.
   */
  private async requireOwner(): Promise<void> {
    const { data } = await this.client.auth.getSession();
    if (data.session?.user.id !== this.userId) throw new Error('The user has signed in or out.');
  }

  private async sweepOrphanedStorageFiles(nowMs: number): Promise<void> {
    const candidates = await this.assets.listOlderThan(nowMs - ORPHAN_GRACE_MS);
    if (candidates.length === 0) return;
    const remaining = await this.listAllRemainingAssets();
    const stillUsed = new Set(remaining.flatMap(referencedAssetIds));
    const orphaned = candidates.filter((id) => !stillUsed.has(id));
    if (orphaned.length > 0) await discardAssets(this.assets, orphaned);
  }

  private async deleteVersionRows(ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    unwrap(await this.client.from('document_versions').delete().in('id', ids).select('id'));
  }

  private async discardUnused(removed: AssetReferences[]): Promise<void> {
    const remaining = await this.listAllRemainingAssets();
    await discardAssets(this.assets, unusedAssetIds(removed, remaining));
  }

  private async listAllRemainingAssets(): Promise<AssetReferences[]> {
    const [liveDocs, versions, deletedDocs] = await Promise.all([
      fetchAllPages((from, to) =>
        this.client.from('documents').select(ASSET_REFERENCE_COLUMNS).order('id').range(from, to),
      ),
      this.listVersionAssets(),
      this.listDeletedDocAssets(),
    ]);
    return [
      ...liveDocs.map(toAssetReferences),
      ...versions.map(toSceneAssetReferences),
      ...deletedDocs.map(toAssetReferences),
    ];
  }

  private listVersionAssets(): Promise<VersionAssetRow[]> {
    return fetchAllPages((from, to) =>
      this.client
        .from('document_versions')
        .select(VERSION_ASSET_COLUMNS)
        .order('id')
        .range(from, to),
    );
  }

  private listDeletedDocAssets(): Promise<DeletedDocAssetRow[]> {
    return fetchAllPages((from, to) =>
      this.client
        .from('deleted_documents')
        .select(DELETED_DOCUMENT_ASSET_COLUMNS)
        .order('id')
        .range(from, to),
    );
  }
}
