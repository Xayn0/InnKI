/**
 * IndexedDB schema for the version history and Recently deleted of guests. It is a database of its own,
 * because a new version of `innki` would lock out tabs that still run version 1.0.
 */
import type { DBSchema } from 'idb';
import type { SceneData } from '@/features/canvas/model/types';
import { historyUnavailable } from '../errors';
import type {
  DeletedDocument,
  DeletedFolder,
  DocumentContent,
  DocumentVersionMeta,
} from '../types';
import { createConnection, type Connection } from './connection';
import type { LocalDocument } from './database';

export interface LocalVersion extends DocumentVersionMeta {
  sceneAssetIds: string[];
}

export interface LocalDeletedFolder extends DeletedFolder {
  parentId: string | null;
}

export type LocalDeletedDocument = DeletedDocument &
  Pick<LocalDocument, 'assetId' | 'pageCount' | 'sceneAssetIds' | 'accountId'>;

export interface LocalDeletedItems {
  folders: LocalDeletedFolder[];
  documents: LocalDeletedDocument[];
}

/** Scenes and contents are kept apart, so that nobody has to read them all to list the rest. */
export interface HistorySchema extends DBSchema {
  versions: { key: string; value: LocalVersion; indexes: { byDocument: string } };
  scenes: { key: string; value: { id: string; scene: SceneData } };
  deletedFolders: { key: string; value: LocalDeletedFolder; indexes: { byRootFolder: string } };
  deletedDocuments: { key: string; value: LocalDeletedDocument; indexes: { byRootFolder: string } };
  contents: { key: string; value: { id: string; content: DocumentContent } };
}

export type HistoryDatabaseProvider = Connection<HistorySchema>;

export function createHistoryDatabaseProvider(name = 'innki-history'): HistoryDatabaseProvider {
  const connect = createConnection<HistorySchema>(name, (database) => {
    const versions = database.createObjectStore('versions', { keyPath: 'id' });
    versions.createIndex('byDocument', 'documentId');
    database.createObjectStore('scenes', { keyPath: 'id' });
    const folders = database.createObjectStore('deletedFolders', { keyPath: 'id' });
    folders.createIndex('byRootFolder', 'rootFolderId');
    const documents = database.createObjectStore('deletedDocuments', { keyPath: 'id' });
    documents.createIndex('byRootFolder', 'rootFolderId');
    database.createObjectStore('contents', { keyPath: 'id' });
  });
  return () =>
    connect().catch((error: unknown) => {
      throw historyUnavailable(error);
    });
}
