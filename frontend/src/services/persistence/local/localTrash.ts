/**
 * TrashRepository for guests (Repository pattern). Documents and Recently deleted are in two IndexedDB
 * databases, so nothing can move between them in one transaction. It is always stored in the new place
 * first: if the page closes in between, it is there twice, but never lost.
 */
import { historyUnavailable, noRoomInTrash, PersistenceError } from '../errors';
import { parentsFirst, subtreeIds } from '../lib/folderTree';
import { isExpired } from '../lib/retention';
import type { TrashRepository } from '../types';
import type { LocalDocument } from './database';
import type { LocalDeletedDocument, LocalDeletedItems } from './historyDatabase';
import { isQuotaError } from './isQuotaError';
import { removeObsoleteVersions, type LocalStores } from './localVersions';
import type { LocalWorkspaceRepository } from './LocalWorkspaceRepository';

export function createLocalTrash(
  stores: LocalStores,
  workspace: LocalWorkspaceRepository,
): TrashRepository {
  const { database, historyDatabase, assets, now } = stores;

  /** `deleteOriginals` runs once everything is stored in Recently deleted. */
  async function moveToTrash(
    items: LocalDeletedItems,
    deleteOriginals: () => Promise<void>,
  ): Promise<void> {
    try {
      await copyToTrash(stores, items);
      await deleteOriginals();
    } catch (error) {
      await removeFromTrash(stores, items);
      throw error;
    }
  }

  async function restoreDocument(
    document: LocalDeletedDocument,
    folderId: string | null,
  ): Promise<string> {
    const { id, kind, title, assetId, pageCount, accountId } = document;
    const [db, history] = await Promise.all([database(), historyDatabase()]);
    const stored = await history.get('contents', id);
    if (!stored) throw notFound();
    const isIdTaken = (await db.getKey('documents', id)) !== undefined;
    const restored = await workspace.createDocument({
      id: isIdTaken ? crypto.randomUUID() : id,
      kind,
      title,
      folderId,
      assetId,
      pageCount,
      accountId,
      content: stored.content,
    });
    await removeFromTrash(stores, { folders: [], documents: [document] });
    return restored.id;
  }

  async function purge(items: LocalDeletedItems): Promise<void> {
    await removeFromTrash(stores, items);
    await assets.deleteUnused(items.documents);
    await removeObsoleteVersions(stores);
  }

  return {
    listDeleted: () => findWhere(stores, ({ deletedAt }) => !isExpired(deletedAt, now())),

    async trashDocument(id) {
      const db = await database();
      const document = await db.get('documents', id);
      if (!document) throw notFound();
      const deletedAt = new Date(now()).toISOString();
      const documents = [{ ...toTrashed(document), rootFolderId: null, deletedAt }];
      await moveToTrash({ folders: [], documents }, () => workspace.deleteDocument(id));
    },

    async trashFolder(id) {
      const db = await database();
      const folders = await db.getAll('folders');
      if (!folders.some((folder) => folder.id === id)) throw notFound();
      const subtree = subtreeIds(folders, id);
      const documents = (await db.getAll('documents')).filter(
        ({ folderId }) => folderId !== null && subtree.has(folderId),
      );
      const deletion = { rootFolderId: id, deletedAt: new Date(now()).toISOString() };
      const items: LocalDeletedItems = {
        folders: folders
          .filter((folder) => subtree.has(folder.id))
          .map(({ id, parentId, name }) => ({ id, parentId, name, ...deletion })),
        documents: documents.map((document) => ({ ...toTrashed(document), ...deletion })),
      };
      await moveToTrash(items, () => workspace.deleteFolder(id));
    },

    async restoreDeleted(id) {
      const { folders, documents } = await findOne(stores, id);
      if (folders.length + documents.length === 0) throw notFound();

      const folderIds = new Set((await workspace.listFolders()).map((folder) => folder.id));
      const ifThere = (folderId: string | null) =>
        folderId !== null && folderIds.has(folderId) ? folderId : null;
      for (const { id, name, parentId } of parentsFirst(folders)) {
        if (folderIds.has(id)) continue;
        await workspace.createFolder({ id, name, parentId: ifThere(parentId) });
        folderIds.add(id);
      }
      const restoredIds: string[] = [];
      for (const document of documents) {
        restoredIds.push(await restoreDocument(document, ifThere(document.folderId)));
      }
      await removeFromTrash(stores, { folders, documents: [] });
      return restoredIds;
    },

    async purgeDeleted(id) {
      await purge(await findOne(stores, id));
    },

    async emptyDeleted() {
      await purge(await findWhere(stores, () => true));
    },

    async purgeExpired() {
      await purge(await findWhere(stores, ({ deletedAt }) => isExpired(deletedAt, now())));
    },
  };
}

/** A document, or a deleted folder with everything in it. */
async function findOne({ historyDatabase }: LocalStores, id: string): Promise<LocalDeletedItems> {
  const db = await historyDatabase();
  const document = await db.get('deletedDocuments', id);
  if (document) return { folders: [], documents: [document] };
  const [folders, documents] = await Promise.all([
    db.getAllFromIndex('deletedFolders', 'byRootFolder', id),
    db.getAllFromIndex('deletedDocuments', 'byRootFolder', id),
  ]);
  return { folders, documents };
}

async function findWhere(
  { historyDatabase }: LocalStores,
  matches: (item: { deletedAt: string }) => boolean,
): Promise<LocalDeletedItems> {
  const db = await historyDatabase();
  const [folders, documents] = await Promise.all([
    db.getAll('deletedFolders'),
    db.getAll('deletedDocuments'),
  ]);
  return { folders: folders.filter(matches), documents: documents.filter(matches) };
}

/** One document after the other, because the contents of a whole folder can be large. */
async function copyToTrash(
  { database, historyDatabase }: LocalStores,
  { folders, documents }: LocalDeletedItems,
): Promise<void> {
  const [db, history] = await Promise.all([database(), historyDatabase()]);
  try {
    for (const document of documents) {
      const stored = await db.get('contents', document.id);
      if (!stored) throw notFound();
      const tx = history.transaction(['deletedDocuments', 'contents'], 'readwrite');
      await Promise.all([
        tx.objectStore('deletedDocuments').put(document),
        tx.objectStore('contents').put({ id: document.id, content: stored.content }),
        tx.done,
      ]);
    }
    const tx = history.transaction('deletedFolders', 'readwrite');
    await Promise.all([...folders.map((folder) => tx.store.put(folder)), tx.done]);
  } catch (error) {
    throw isQuotaError(error) ? noRoomInTrash(error) : historyUnavailable(error);
  }
}

async function removeFromTrash(
  { historyDatabase }: LocalStores,
  { folders, documents }: LocalDeletedItems,
): Promise<void> {
  const db = await historyDatabase();
  const tx = db.transaction(['deletedFolders', 'deletedDocuments', 'contents'], 'readwrite');
  await Promise.all([
    ...folders.map(({ id }) => tx.objectStore('deletedFolders').delete(id)),
    ...documents.flatMap(({ id }) => [
      tx.objectStore('deletedDocuments').delete(id),
      tx.objectStore('contents').delete(id),
    ]),
    tx.done,
  ]);
}

/** Restoring creates a new document, so the old times are of no use. */
function toTrashed({ createdAt: _created, updatedAt: _updated, ...document }: LocalDocument) {
  return document;
}

function notFound(): PersistenceError {
  return new PersistenceError('not-found', 'This is no longer there.');
}
