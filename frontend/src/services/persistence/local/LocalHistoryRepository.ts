/**
 * HistoryRepository for guests (Repository pattern): stores version history and Recently deleted in
 * a separate IndexedDB database (`innki-history`), leaving `innki` (v1) untouched for tabs that
 * still run version 1.0.
 */
import { PersistenceError } from '../errors';
import {
  collectSceneAssetIds,
  discardAssets,
  unusedAssetIds,
  type AssetReferences,
} from '../lib/assetReferences';
import { parentsFirst, subtreeIds } from '../lib/folderTree';
import { sceneHash } from '../lib/sceneHash';
import {
  isAutoVersionDue,
  isExpired,
  MAX_DELETED_DOCUMENTS,
  MAX_DELETED_FOLDERS,
  MAX_VERSIONS_PER_ACCOUNT,
  selectOverflow,
  selectVersionsToKeep,
} from '../lib/versionRetention';
import type {
  AssetStore,
  DeletedDocumentMeta,
  DeletedDocumentRecord,
  DeletedFolderRecord,
  DeletedItems,
  DocumentMeta,
  DocumentVersion,
  DocumentVersionMeta,
  FolderRecord,
  HistoryRepository,
  VersionReason,
} from '../types';
import type { DatabaseProvider, LocalDocument } from './database';
import type {
  HistoryDatabase,
  HistoryDatabaseProvider,
  LocalDeletedDocument,
  LocalVersionRecord,
} from './historyDatabase';
import type { LocalWorkspaceRepository } from './LocalWorkspaceRepository';

export class LocalHistoryRepository implements HistoryRepository {
  private readonly historyDb: HistoryDatabaseProvider;
  private readonly workspaceDb: DatabaseProvider;
  private readonly workspace: LocalWorkspaceRepository;
  private readonly assets: AssetStore;
  private readonly now: () => number;

  constructor(
    historyDb: HistoryDatabaseProvider,
    workspaceDb: DatabaseProvider,
    workspace: LocalWorkspaceRepository,
    assets: AssetStore,
    now: () => number = () => Date.now(),
  ) {
    this.historyDb = historyDb;
    this.workspaceDb = workspaceDb;
    this.workspace = workspace;
    this.assets = assets;
    this.now = now;
  }

  /**
   * Asset references held by version history and Recently deleted, for LocalWorkspaceRepository's
   * unused-file check. Returns null when the history database cannot be read (fail safe).
   */
  async listAssetReferences(): Promise<AssetReferences[] | null> {
    try {
      const db = await this.historyDb();
      const [versions, deletedDocs] = await Promise.all([
        db.getAll('versions'),
        db.getAll('deletedDocuments'),
      ]);
      return [
        ...versions.map(({ sceneAssetIds }) => ({ sceneAssetIds })),
        ...deletedDocs.map(({ assetId, sceneAssetIds }) => ({ assetId, sceneAssetIds })),
      ];
    } catch {
      return null;
    }
  }

  async listVersions(documentId: string): Promise<DocumentVersionMeta[]> {
    const db = await this.openHistory();
    const nowMs = this.now();
    const records = await db.getAllFromIndex('versions', 'byDocument', documentId);
    const { keep } = selectVersionsToKeep(records, nowMs);
    return keep.map(toVersionMeta);
  }

  async loadVersion(versionId: string): Promise<DocumentVersion> {
    const db = await this.openHistory();
    const record = await db.get('versions', versionId);
    if (!record || isExpired(record.savedAt, this.now())) {
      throw new PersistenceError('not-found', 'This version is no longer available.');
    }
    const { sceneAssetIds: _assets, ...version } = record;
    return version;
  }

  async saveVersion(input: {
    documentId: string;
    reason: VersionReason;
    scene: DocumentVersion['scene'];
  }): Promise<DocumentVersionMeta | null> {
    const db = await this.openHistory();
    const nowMs = this.now();
    const hash = await sceneHash(input.scene);
    const existing = await db.getAllFromIndex('versions', 'byDocument', input.documentId);
    const active = existing.filter((record) => !isExpired(record.savedAt, nowMs));

    if (active.some((record) => record.sceneHash === hash)) return null;
    const newest = [...active].sort((a, b) => b.savedAt.localeCompare(a.savedAt))[0];
    if (input.reason === 'auto' && !isAutoVersionDue(newest?.savedAt ?? null, nowMs)) return null;

    const record: LocalVersionRecord = {
      id: crypto.randomUUID(),
      documentId: input.documentId,
      savedAt: new Date(nowMs).toISOString(),
      reason: input.reason,
      sceneHash: hash,
      scene: input.scene,
      sceneAssetIds: collectSceneAssetIds(input.scene),
    };

    const { remove: docPruned } = selectVersionsToKeep([...existing, record], nowMs);
    const removedRefs = await this.writeVersionWithThinning(db, record, docPruned);
    if (removedRefs.length > 0) await this.discardUnused(removedRefs);
    return toVersionMeta(record);
  }

  async deleteVersion(versionId: string): Promise<void> {
    const db = await this.openHistory();
    const record = await db.get('versions', versionId);
    if (!record) return;
    await db.delete('versions', versionId);
    await this.discardUnused([{ sceneAssetIds: record.sceneAssetIds }]);
  }

  async deleteDocumentVersions(documentId: string): Promise<void> {
    const db = await this.openHistory();
    const records = await db.getAllFromIndex('versions', 'byDocument', documentId);
    if (records.length === 0) return;
    const tx = db.transaction('versions', 'readwrite');
    for (const record of records) await tx.store.delete(record.id);
    await tx.done;
    await this.discardUnused(records.map(({ sceneAssetIds }) => ({ sceneAssetIds })));
  }

  async listDeleted(): Promise<DeletedItems> {
    const db = await this.openHistory();
    const nowMs = this.now();
    const [folders, documents] = await Promise.all([
      db.getAll('deletedFolders'),
      db.getAll('deletedDocuments'),
    ]);
    return {
      folders: folders
        .filter((folder) => !isExpired(folder.deletedAt, nowMs))
        .sort((a, b) => b.deletedAt.localeCompare(a.deletedAt)),
      documents: documents
        .filter((doc) => !isExpired(doc.deletedAt, nowMs))
        .sort((a, b) => b.deletedAt.localeCompare(a.deletedAt))
        .map(toDeletedDocumentMeta),
    };
  }

  async loadDeletedDocument(id: string): Promise<DeletedDocumentRecord> {
    const db = await this.openHistory();
    const record = await db.get('deletedDocuments', id);
    if (!record || isExpired(record.deletedAt, this.now())) {
      throw new PersistenceError('not-found', 'This deleted document is no longer available.');
    }
    const { sceneAssetIds: _assets, accountId: _account, ...doc } = record;
    return doc;
  }

  async trashDocument(id: string): Promise<void> {
    const wdb = await this.workspaceDb();
    const [document, stored] = await Promise.all([
      wdb.get('documents', id),
      wdb.get('contents', id),
    ]);
    if (!document || !stored) {
      throw new PersistenceError('not-found', 'This document no longer exists.');
    }

    const db = await this.openHistory();
    const trashed: LocalDeletedDocument = {
      id: document.id,
      folderId: document.folderId,
      rootFolderId: null,
      kind: document.kind,
      title: document.title,
      assetId: document.assetId,
      pageCount: document.pageCount,
      createdAt: document.createdAt,
      updatedAt: document.updatedAt,
      deletedAt: new Date(this.now()).toISOString(),
      content: stored.content,
      sceneAssetIds: collectSceneAssetIds(stored.content.scene),
      accountId: document.accountId,
    };

    const evictedRefs = await this.putDeletedDocuments(db, [trashed]);
    try {
      await this.workspace.deleteDocument(id);
    } catch (error) {
      await db.delete('deletedDocuments', id).catch(() => {});
      throw error;
    }
    if (evictedRefs.length > 0) await this.discardUnused(evictedRefs);
  }

  async trashFolder(id: string): Promise<string[]> {
    const wdb = await this.workspaceDb();
    const [allFolders, allDocs] = await Promise.all([
      wdb.getAll('folders'),
      wdb.getAll('documents'),
    ]);
    const folderIds = subtreeIds(allFolders, id);
    const folders = allFolders.filter((folder) => folderIds.has(folder.id));
    if (folders.length === 0) return [];

    const docs = allDocs.filter((doc) => doc.folderId !== null && folderIds.has(doc.folderId));
    const contents = await Promise.all(docs.map((doc) => wdb.get('contents', doc.id)));
    const deletedAt = new Date(this.now()).toISOString();

    const trashedFolders: DeletedFolderRecord[] = folders.map((folder) => ({
      ...folder,
      rootFolderId: id,
      deletedAt,
    }));
    const trashedDocs: LocalDeletedDocument[] = docs.flatMap((doc, index) => {
      const stored = contents[index];
      if (!stored) return [];
      return [
        {
          id: doc.id,
          folderId: doc.folderId,
          rootFolderId: id,
          kind: doc.kind,
          title: doc.title,
          assetId: doc.assetId,
          pageCount: doc.pageCount,
          createdAt: doc.createdAt,
          updatedAt: doc.updatedAt,
          deletedAt,
          content: stored.content,
          sceneAssetIds: collectSceneAssetIds(stored.content.scene),
          accountId: doc.accountId,
        },
      ];
    });

    const db = await this.openHistory();
    const evictedRefs = await this.putDeletedSubtree(db, trashedFolders, trashedDocs);
    try {
      await this.workspace.deleteFolder(id);
    } catch (error) {
      const tx = db.transaction(['deletedFolders', 'deletedDocuments'], 'readwrite');
      for (const folder of trashedFolders) await tx.objectStore('deletedFolders').delete(folder.id);
      for (const doc of trashedDocs) await tx.objectStore('deletedDocuments').delete(doc.id);
      await tx.done.catch(() => {});
      throw error;
    }
    if (evictedRefs.length > 0) await this.discardUnused(evictedRefs);
    return docs.map((doc) => doc.id);
  }

  async restoreDocument(id: string): Promise<DocumentMeta> {
    const db = await this.openHistory();
    const record = await db.get('deletedDocuments', id);
    if (!record || isExpired(record.deletedAt, this.now())) {
      throw new PersistenceError('not-found', 'This deleted document is no longer available.');
    }

    const [folders, existingDocs] = await Promise.all([
      this.workspace.listFolders(),
      this.workspace.listDocuments(),
    ]);
    const folderIds = new Set(folders.map((folder) => folder.id));
    const existingDocIds = new Set(existingDocs.map((doc) => doc.id));
    const folderId =
      record.folderId !== null && folderIds.has(record.folderId) ? record.folderId : null;
    const restoredId = existingDocIds.has(record.id) ? crypto.randomUUID() : record.id;

    const restored = await this.workspace.createDocument({
      id: restoredId,
      kind: record.kind,
      title: record.title,
      folderId,
      assetId: record.assetId,
      pageCount: record.pageCount,
      content: record.content,
      accountId: record.accountId,
    });
    await db.delete('deletedDocuments', id);
    return restored;
  }

  async restoreFolder(
    rootFolderId: string,
  ): Promise<{ folders: FolderRecord[]; documents: DocumentMeta[] }> {
    const db = await this.openHistory();
    const nowMs = this.now();
    const [allDeletedFolders, allDeletedDocs] = await Promise.all([
      db.getAllFromIndex('deletedFolders', 'byRootFolder', rootFolderId),
      db.getAllFromIndex('deletedDocuments', 'byRootFolder', rootFolderId),
    ]);
    const folders = allDeletedFolders.filter((folder) => !isExpired(folder.deletedAt, nowMs));
    const docs = allDeletedDocs.filter((doc) => !isExpired(doc.deletedAt, nowMs));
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
        accountId: doc.accountId,
      });
      liveDocIds.add(created.id);
      restoredDocs.push(created);
      restoredDocTrashIds.push(doc.id);
    }

    const tx = db.transaction(['deletedFolders', 'deletedDocuments'], 'readwrite');
    for (const fid of restoredFolderTrashIds) await tx.objectStore('deletedFolders').delete(fid);
    for (const did of restoredDocTrashIds) await tx.objectStore('deletedDocuments').delete(did);
    await tx.done;

    return { folders: restoredFolders, documents: restoredDocs };
  }

  async purgeDeletedDocument(id: string): Promise<void> {
    const db = await this.openHistory();
    const [doc, versions] = await Promise.all([
      db.get('deletedDocuments', id),
      db.getAllFromIndex('versions', 'byDocument', id),
    ]);
    const tx = db.transaction(['deletedDocuments', 'versions'], 'readwrite');
    if (doc) await tx.objectStore('deletedDocuments').delete(id);
    for (const version of versions) await tx.objectStore('versions').delete(version.id);
    await tx.done;

    const removed: AssetReferences[] = [
      ...(doc ? [{ assetId: doc.assetId, sceneAssetIds: doc.sceneAssetIds }] : []),
      ...versions.map(({ sceneAssetIds }) => ({ sceneAssetIds })),
    ];
    if (removed.length > 0) await this.discardUnused(removed);
  }

  async purgeDeletedFolder(rootFolderId: string): Promise<void> {
    const db = await this.openHistory();
    const [folders, docs] = await Promise.all([
      db.getAllFromIndex('deletedFolders', 'byRootFolder', rootFolderId),
      db.getAllFromIndex('deletedDocuments', 'byRootFolder', rootFolderId),
    ]);
    const versionGroups = await Promise.all(
      docs.map((doc) => db.getAllFromIndex('versions', 'byDocument', doc.id)),
    );
    const versions = versionGroups.flat();

    const tx = db.transaction(['deletedFolders', 'deletedDocuments', 'versions'], 'readwrite');
    for (const folder of folders) await tx.objectStore('deletedFolders').delete(folder.id);
    for (const doc of docs) await tx.objectStore('deletedDocuments').delete(doc.id);
    for (const version of versions) await tx.objectStore('versions').delete(version.id);
    await tx.done;

    const removed: AssetReferences[] = [
      ...docs.map(({ assetId, sceneAssetIds }) => ({ assetId, sceneAssetIds })),
      ...versions.map(({ sceneAssetIds }) => ({ sceneAssetIds })),
    ];
    if (removed.length > 0) await this.discardUnused(removed);
  }

  async emptyDeleted(): Promise<void> {
    const db = await this.openHistory();
    const [folders, docs] = await Promise.all([
      db.getAll('deletedFolders'),
      db.getAll('deletedDocuments'),
    ]);
    const versionGroups = await Promise.all(
      docs.map((doc) => db.getAllFromIndex('versions', 'byDocument', doc.id)),
    );
    const versions = versionGroups.flat();

    const tx = db.transaction(['deletedFolders', 'deletedDocuments', 'versions'], 'readwrite');
    for (const folder of folders) await tx.objectStore('deletedFolders').delete(folder.id);
    for (const doc of docs) await tx.objectStore('deletedDocuments').delete(doc.id);
    for (const version of versions) await tx.objectStore('versions').delete(version.id);
    await tx.done;

    const removed: AssetReferences[] = [
      ...docs.map(({ assetId, sceneAssetIds }) => ({ assetId, sceneAssetIds })),
      ...versions.map(({ sceneAssetIds }) => ({ sceneAssetIds })),
    ];
    if (removed.length > 0) await this.discardUnused(removed);
  }

  async purgeExpired(): Promise<void> {
    const db = await this.openHistory();
    const wdb = await this.workspaceDb();
    const nowMs = this.now();
    const [liveDocs, deletedDocs, deletedFolders, versions] = await Promise.all([
      wdb.getAll('documents'),
      db.getAll('deletedDocuments'),
      db.getAll('deletedFolders'),
      db.getAll('versions'),
    ]);

    const expiredDocs = deletedDocs.filter((doc) => isExpired(doc.deletedAt, nowMs));
    const remainingDeletedDocIds = new Set(
      deletedDocs.filter((doc) => !isExpired(doc.deletedAt, nowMs)).map((doc) => doc.id),
    );
    const liveDocIds = new Set(liveDocs.map((doc) => doc.id));
    const expiredFolders = deletedFolders.filter((folder) => isExpired(folder.deletedAt, nowMs));
    const expiredVersions = versions.filter(
      (version) =>
        isExpired(version.savedAt, nowMs) ||
        (!liveDocIds.has(version.documentId) && !remainingDeletedDocIds.has(version.documentId)),
    );

    if (expiredDocs.length === 0 && expiredFolders.length === 0 && expiredVersions.length === 0) {
      return;
    }

    const tx = db.transaction(['deletedFolders', 'deletedDocuments', 'versions'], 'readwrite');
    for (const folder of expiredFolders) await tx.objectStore('deletedFolders').delete(folder.id);
    for (const doc of expiredDocs) await tx.objectStore('deletedDocuments').delete(doc.id);
    for (const version of expiredVersions) await tx.objectStore('versions').delete(version.id);
    await tx.done;

    const removed: AssetReferences[] = [
      ...expiredDocs.map(({ assetId, sceneAssetIds }) => ({ assetId, sceneAssetIds })),
      ...expiredVersions.map(({ sceneAssetIds }) => ({ sceneAssetIds })),
    ];
    if (removed.length > 0) await this.discardUnused(removed);
  }

  private async writeVersionWithThinning(
    db: HistoryDatabase,
    record: LocalVersionRecord,
    docPruned: LocalVersionRecord[],
  ): Promise<AssetReferences[]> {
    const attempt = async (aggressive: boolean): Promise<AssetReferences[]> => {
      const tx = db.transaction('versions', 'readwrite');
      const store = tx.objectStore('versions');
      const all = await store.getAll();
      const pruneIds = new Set(docPruned.map((item) => item.id));
      const remaining = [...all.filter((item) => !pruneIds.has(item.id)), record];
      const cap = aggressive
        ? Math.max(10, Math.floor(remaining.length / 2))
        : MAX_VERSIONS_PER_ACCOUNT;
      const overflow = selectOverflow(remaining, (item) => item.savedAt, cap, new Set([record.id]));
      const removed = [...docPruned, ...overflow];
      for (const item of removed) await store.delete(item.id);
      await store.put(record);
      await tx.done;
      return removed.map(({ sceneAssetIds }) => ({ sceneAssetIds }));
    };

    try {
      return await attempt(false);
    } catch (error) {
      if (!isQuotaError(error)) throw unavailableError(error);
      try {
        return await attempt(true);
      } catch (retryError) {
        throw unavailableError(retryError);
      }
    }
  }

  private async putDeletedDocuments(
    db: HistoryDatabase,
    records: LocalDeletedDocument[],
  ): Promise<AssetReferences[]> {
    return this.putDeletedSubtree(db, [], records);
  }

  private async putDeletedSubtree(
    db: HistoryDatabase,
    folders: DeletedFolderRecord[],
    docs: LocalDeletedDocument[],
  ): Promise<AssetReferences[]> {
    const protectedDocIds = new Set(docs.map((doc) => doc.id));
    const protectedFolderIds = new Set(folders.map((folder) => folder.id));
    const attempt = async (aggressive: boolean): Promise<AssetReferences[]> => {
      const tx = db.transaction(['deletedFolders', 'deletedDocuments'], 'readwrite');
      const folderStore = tx.objectStore('deletedFolders');
      const docStore = tx.objectStore('deletedDocuments');
      const [allFolders, allDocs] = await Promise.all([folderStore.getAll(), docStore.getAll()]);

      const mergedFolders = [
        ...allFolders.filter((item) => !protectedFolderIds.has(item.id)),
        ...folders,
      ];
      const mergedDocs = [...allDocs.filter((item) => !protectedDocIds.has(item.id)), ...docs];

      const docCap = aggressive
        ? Math.max(docs.length, Math.floor(mergedDocs.length / 2))
        : MAX_DELETED_DOCUMENTS;
      const droppedFolders = selectOverflow(
        mergedFolders,
        (item) => item.deletedAt,
        MAX_DELETED_FOLDERS,
        protectedFolderIds,
      );
      const droppedDocs = selectOverflow(
        mergedDocs,
        (item) => item.deletedAt,
        docCap,
        protectedDocIds,
      );

      for (const folder of droppedFolders) await folderStore.delete(folder.id);
      for (const doc of droppedDocs) await docStore.delete(doc.id);
      for (const folder of folders) await folderStore.put(folder);
      for (const doc of docs) await docStore.put(doc);
      await tx.done;
      return droppedDocs.map(({ assetId, sceneAssetIds }) => ({ assetId, sceneAssetIds }));
    };

    try {
      return await attempt(false);
    } catch (error) {
      if (!isQuotaError(error)) throw unavailableError(error);
      try {
        return await attempt(true);
      } catch (retryError) {
        throw unavailableError(retryError);
      }
    }
  }

  private async discardUnused(removed: AssetReferences[]): Promise<void> {
    const [wdb, hdb] = await Promise.all([this.workspaceDb(), this.historyDb()]);
    const [liveDocs, versions, deletedDocs] = await Promise.all([
      wdb.getAll('documents'),
      hdb.getAll('versions'),
      hdb.getAll('deletedDocuments'),
    ]);
    const remaining: AssetReferences[] = [
      ...liveDocs.map(toDocAssetReferences),
      ...versions.map(({ sceneAssetIds }) => ({ sceneAssetIds })),
      ...deletedDocs.map(({ assetId, sceneAssetIds }) => ({ assetId, sceneAssetIds })),
    ];
    await discardAssets(this.assets, unusedAssetIds(removed, remaining));
  }

  private async openHistory(): Promise<HistoryDatabase> {
    try {
      return await this.historyDb();
    } catch (error) {
      throw unavailableError(error);
    }
  }
}

function toDocAssetReferences({ assetId, sceneAssetIds }: LocalDocument): AssetReferences {
  return { assetId, sceneAssetIds };
}

function toVersionMeta({
  scene: _scene,
  sceneAssetIds: _assets,
  ...meta
}: LocalVersionRecord): DocumentVersionMeta {
  return meta;
}

function toDeletedDocumentMeta({
  content: _content,
  sceneAssetIds: _assets,
  accountId: _account,
  ...meta
}: LocalDeletedDocument): DeletedDocumentMeta {
  return meta;
}

function isQuotaError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'QuotaExceededError';
}

function unavailableError(cause: unknown): PersistenceError {
  return new PersistenceError(
    'unavailable',
    'History is not available in this browser right now.',
    { cause },
  );
}
