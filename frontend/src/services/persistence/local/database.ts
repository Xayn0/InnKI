/** IndexedDB schema for guest data, and the (lazy) connection to it. */
import type { DBSchema } from 'idb';
import type { DocumentContent, DocumentMeta, FolderRecord } from '../types';
import { createConnection, type Connection } from './connection';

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

export type DatabaseProvider = Connection<LocalSchema>;

export function createDatabaseProvider(name = 'innki'): DatabaseProvider {
  return createConnection<LocalSchema>(name, (database) => {
    database.createObjectStore('folders', { keyPath: 'id' });
    database.createObjectStore('documents', { keyPath: 'id' });
    database.createObjectStore('contents', { keyPath: 'id' });
    database.createObjectStore('assets', { keyPath: 'id' });
  });
}
