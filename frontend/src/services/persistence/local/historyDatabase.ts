/**
 * Separate IndexedDB database (`innki-history`) for guest version history and Recently deleted.
 * Kept separate from `innki` (v1) so tabs still running version 1.0 are never locked out by a
 * schema version bump.
 */
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { DeletedDocumentRecord, DeletedFolderRecord, DocumentVersion } from '../types';

export interface LocalVersionRecord extends DocumentVersion {
  /** Files used inside the version's scene, for unused-file checks without scanning scenes. */
  sceneAssetIds: string[];
}

export interface LocalDeletedDocument extends DeletedDocumentRecord {
  sceneAssetIds: string[];
  /** See CreateDocumentInput. */
  accountId?: string;
}

export interface HistorySchema extends DBSchema {
  versions: {
    key: string;
    value: LocalVersionRecord;
    indexes: { byDocument: string; bySavedAt: string };
  };
  deletedDocuments: {
    key: string;
    value: LocalDeletedDocument;
    indexes: { byDeletedAt: string; byRootFolder: string };
  };
  deletedFolders: {
    key: string;
    value: DeletedFolderRecord;
    indexes: { byDeletedAt: string; byRootFolder: string };
  };
}

export type HistoryDatabase = IDBPDatabase<HistorySchema>;
export type HistoryDatabaseProvider = () => Promise<HistoryDatabase>;

export function createHistoryDatabaseProvider(name = 'innki-history'): HistoryDatabaseProvider {
  let connection: Promise<HistoryDatabase> | null = null;

  const reset = () => {
    connection = null;
  };

  const open = async () => {
    const database = await openDB<HistorySchema>(name, 1, {
      upgrade(db) {
        const versions = db.createObjectStore('versions', { keyPath: 'id' });
        versions.createIndex('byDocument', 'documentId');
        versions.createIndex('bySavedAt', 'savedAt');

        const deletedDocs = db.createObjectStore('deletedDocuments', { keyPath: 'id' });
        deletedDocs.createIndex('byDeletedAt', 'deletedAt');
        deletedDocs.createIndex('byRootFolder', 'rootFolderId');

        const deletedFolders = db.createObjectStore('deletedFolders', { keyPath: 'id' });
        deletedFolders.createIndex('byDeletedAt', 'deletedAt');
        deletedFolders.createIndex('byRootFolder', 'rootFolderId');
      },
      blocking: () => {
        database.close();
        reset();
      },
      terminated: reset,
    });
    return database;
  };

  return () => {
    connection ??= open().catch((error: unknown) => {
      reset();
      throw error;
    });
    return connection;
  };
}
