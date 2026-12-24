/** VersionRepository for guests (Repository pattern), in the IndexedDB database `innki-history`. */
import { nextTask } from '@/shared/lib/nextTask';
import { PersistenceError } from '../errors';
import { collectSceneAssetIds } from '../lib/assetReferences';
import { isExpired } from '../lib/retention';
import { hashIfNew, newestFirst, versionsToKeep } from '../lib/versionRules';
import type { NewVersion, VersionRepository } from '../types';
import type { DatabaseProvider } from './database';
import type { HistoryDatabaseProvider, LocalVersion } from './historyDatabase';
import { isQuotaError } from './isQuotaError';
import type { LocalAssetStore } from './LocalAssetStore';

/** What the history of guests is built on. */
export interface LocalStores {
  database: DatabaseProvider;
  historyDatabase: HistoryDatabaseProvider;
  assets: LocalAssetStore;
  now: () => number;
}

/** Of all documents together, as in an account. */
const MAX_VERSIONS = 500;

export function createLocalVersions(stores: LocalStores): VersionRepository {
  const { historyDatabase, now } = stores;

  async function versionsOf(documentId: string): Promise<LocalVersion[]> {
    const db = await historyDatabase();
    return db.getAllFromIndex('versions', 'byDocument', documentId);
  }

  return {
    async listVersions(documentId) {
      return versionsToKeep(await versionsOf(documentId), now());
    },

    async loadVersion(versionId) {
      const db = await historyDatabase();
      const [version, stored] = await Promise.all([
        db.get('versions', versionId),
        db.get('scenes', versionId),
      ]);
      if (!version || !stored) {
        throw new PersistenceError('not-found', 'This version is no longer available.');
      }
      return { ...version, scene: stored.scene };
    },

    async saveVersion(version, pause = nextTask) {
      const existing = await versionsOf(version.documentId);
      const kept = versionsToKeep(existing, now());
      const sceneHash = await hashIfNew(version, kept, now(), pause);
      if (!sceneHash) return;

      await storeVersion(stores, version, sceneHash);
      const thinnedOut = existing.filter((old) => !kept.includes(old));
      await removeVersions(stores, thinnedOut);
      await keepNewestVersions(stores, MAX_VERSIONS);
    },

    async deleteVersion(versionId) {
      const db = await historyDatabase();
      const version = await db.get('versions', versionId);
      if (version) await removeVersions(stores, [version]);
    },

    async deleteDocumentVersions(documentId) {
      await removeVersions(stores, await versionsOf(documentId));
    },
  };
}

/** Removes what is older than 30 days, and the versions of documents that are gone for good. */
export async function removeObsoleteVersions(stores: LocalStores): Promise<void> {
  const [db, history] = await Promise.all([stores.database(), stores.historyDatabase()]);
  const [versions, ...documentIds] = await Promise.all([
    history.getAll('versions'),
    db.getAllKeys('documents'),
    history.getAllKeys('deletedDocuments'),
  ]);
  const existing = new Set(documentIds.flat());
  const obsolete = versions.filter(
    ({ savedAt, documentId }) => isExpired(savedAt, stores.now()) || !existing.has(documentId),
  );
  await removeVersions(stores, obsolete);
}

async function storeVersion(
  stores: LocalStores,
  { scene, ...version }: NewVersion,
  sceneHash: string,
): Promise<void> {
  const db = await stores.historyDatabase();
  const id = crypto.randomUUID();
  const savedAt = new Date(stores.now()).toISOString();
  const sceneAssetIds = collectSceneAssetIds(scene);
  const store = async () => {
    const tx = db.transaction(['versions', 'scenes'], 'readwrite');
    await Promise.all([
      tx.objectStore('versions').put({ ...version, id, sceneHash, savedAt, sceneAssetIds }),
      tx.objectStore('scenes').put({ id, scene }),
      tx.done,
    ]);
  };
  try {
    await store();
  } catch (error) {
    if (!isQuotaError(error)) throw error;
    await keepNewestVersions(stores, (await db.count('versions')) / 2);
    await store();
  }
}

/** The oldest versions make room, whichever documents they belong to. */
async function keepNewestVersions(stores: LocalStores, limit: number): Promise<void> {
  const db = await stores.historyDatabase();
  await removeVersions(stores, newestFirst(await db.getAll('versions')).slice(limit));
}

async function removeVersions(
  { historyDatabase, assets }: LocalStores,
  versions: LocalVersion[],
): Promise<void> {
  if (versions.length === 0) return;
  const db = await historyDatabase();
  const tx = db.transaction(['versions', 'scenes'], 'readwrite');
  await Promise.all([
    ...versions.flatMap(({ id }) => [
      tx.objectStore('versions').delete(id),
      tx.objectStore('scenes').delete(id),
    ]),
    tx.done,
  ]);
  await assets.deleteUnused(versions);
}
