/** IndexedDB schema for guest data, and the (lazy) connection to it. */
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { DocumentContent, DocumentMeta, FolderRecord } from '../types';

export interface LocalDocument extends DocumentMeta {
  /** Files used inside the scene, so deleting a document need not read every other scene. */
  sceneAssetIds: string[];
  /** See CreateDocumentInput. */
  accountId?: string;
}

export interface LocalSchema extends DBSchema {
  folders: { key: string; value: FolderRecord };
  /** Document metadata. Kept apart from the content so listing documents stays fast. */
  documents: { key: string; value: LocalDocument };
  contents: { key: string; value: { id: string; version: number; content: DocumentContent } };
  /** Raw bytes instead of Blobs, which Safari has a history of losing in IndexedDB. */
  assets: { key: string; value: { id: string; contentType: string; bytes: ArrayBuffer } };
}

export type LocalDatabase = IDBPDatabase<LocalSchema>;

/** Returns the open database. Opens it on first use, and again if the browser closed it. */
export type DatabaseProvider = () => Promise<LocalDatabase>;

export function createDatabaseProvider(name = 'innki'): DatabaseProvider {
  let connection: Promise<LocalDatabase> | null = null;

  const reset = () => {
    connection = null;
  };

  const open = async () => {
    const database = await openDB<LocalSchema>(name, 1, {
      upgrade(db) {
        db.createObjectStore('folders', { keyPath: 'id' });
        db.createObjectStore('documents', { keyPath: 'id' });
        db.createObjectStore('contents', { keyPath: 'id' });
        db.createObjectStore('assets', { keyPath: 'id' });
      },
      // Another tab runs a newer app version and needs to upgrade: step aside.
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
