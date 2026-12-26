import type { DBSchema } from 'idb';
import type { DocumentContent, DocumentMeta, FolderRecord } from '../types';
import { createConnection, type Connection } from './connection';

export interface LocalDocument extends DocumentMeta {
  sceneAssetIds: string[];

  accountId?: string;
}

export interface LocalSchema extends DBSchema {
  folders: { key: string; value: FolderRecord };

  documents: { key: string; value: LocalDocument };
  contents: { key: string; value: { id: string; version: number; content: DocumentContent } };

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
