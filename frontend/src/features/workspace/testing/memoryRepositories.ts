/** Repositories that live in memory, so tests can switch accounts and make saving fail. */
import { createEmptyScene } from '@/features/canvas/model/types';
import {
  isAutoVersionDue,
  parentsFirst,
  PersistenceError,
  sceneHash,
  subtreeIds,
  type DeletedDocumentRecord,
  type DeletedFolderRecord,
  type DocumentContent,
  type DocumentMeta,
  type DocumentVersion,
  type FolderRecord,
  type Repositories,
} from '@/services/persistence';

export interface MemoryRepositories extends Repositories {
  contents: Map<string, DocumentContent>;
  versions: DocumentVersion[];
  deletedDocuments: DeletedDocumentRecord[];
  deletedFolders: DeletedFolderRecord[];
  /** While true, every save and every load of the lists is rejected. */
  isOffline: boolean;
  /** While true, history operations fail with `unavailable` (like an unmigrated database). */
  isHistoryUnavailable: boolean;
  /** Adds a document without going through the app. */
  seed(id: string, content?: Partial<DocumentContent>): void;
}

export function createMemoryRepositories(mode: Repositories['mode']): MemoryRepositories {
  const contents = new Map<string, DocumentContent>();
  let documents: DocumentMeta[] = [];
  let folders: FolderRecord[] = [];
  const versions: DocumentVersion[] = [];
  const deletedDocuments: DeletedDocumentRecord[] = [];
  const deletedFolders: DeletedFolderRecord[] = [];
  const now = () => new Date().toISOString();

  const requireConnection = () => {
    if (repositories.isOffline) throw new PersistenceError('network', 'You are offline.');
  };
  const requireHistory = () => {
    requireConnection();
    if (repositories.isHistoryUnavailable) {
      throw new PersistenceError('unavailable', 'History is not available right now.');
    }
  };

  const repositories: MemoryRepositories = {
    mode,
    contents,
    versions,
    deletedDocuments,
    deletedFolders,
    isOffline: false,
    isHistoryUnavailable: false,

    seed(id, content) {
      const timestamps = { createdAt: now(), updatedAt: now() };
      documents = [...documents, { id, folderId: null, kind: 'draft', title: id, ...timestamps }];
      contents.set(id, { scene: createEmptyScene(), camera: null, thread: [], ...content });
    },

    workspace: {
      async listFolders() {
        requireConnection();
        return folders;
      },
      async createFolder({ id = crypto.randomUUID(), name, parentId }) {
        const folder = { id, name, parentId, createdAt: now(), updatedAt: now() };
        folders = [...folders, folder];
        return folder;
      },
      async updateFolder(id, patch) {
        requireConnection();
        folders = folders.map((folder) => (folder.id === id ? { ...folder, ...patch } : folder));
      },
      async deleteFolder(id) {
        const removed = subtreeIds(folders, id);
        folders = folders.filter((folder) => !removed.has(folder.id));
        const goneDocs = documents.filter(
          (doc) => doc.folderId !== null && removed.has(doc.folderId),
        );
        documents = documents.filter((doc) => doc.folderId === null || !removed.has(doc.folderId));
        for (const doc of goneDocs) contents.delete(doc.id);
      },
      async listDocuments() {
        requireConnection();
        return documents;
      },
      async createDocument({ id = crypto.randomUUID(), content, ...meta }) {
        const document = { id, ...meta, createdAt: now(), updatedAt: now() };
        documents = [...documents, document];
        contents.set(id, content);
        return document;
      },
      async updateDocumentMeta(id, patch) {
        requireConnection();
        documents = documents.map((document) =>
          document.id === id ? { ...document, ...patch } : document,
        );
      },
      async loadContent(id) {
        const content = contents.get(id);
        if (!content) throw documentNotFound();
        return content;
      },
      async saveContent(id, content) {
        requireConnection();
        if (!contents.has(id)) throw documentNotFound();
        contents.set(id, content);
      },
      async deleteDocument(id) {
        documents = documents.filter((document) => document.id !== id);
        contents.delete(id);
      },
    },

    assets: {
      put: async () => crypto.randomUUID(),
      get: async () => new Blob(),
      delete: async () => {},
    },

    history: {
      async listVersions(documentId) {
        requireHistory();
        return versions
          .filter((version) => version.documentId === documentId)
          .sort((a, b) => b.savedAt.localeCompare(a.savedAt))
          .map(({ scene: _scene, ...meta }) => meta);
      },
      async loadVersion(versionId) {
        requireHistory();
        const found = versions.find((version) => version.id === versionId);
        if (!found) throw new PersistenceError('not-found', 'This version is no longer available.');
        return found;
      },
      async saveVersion({ documentId, reason, scene }) {
        requireHistory();
        const hash = await sceneHash(scene);
        const existing = versions
          .filter((version) => version.documentId === documentId)
          .sort((a, b) => b.savedAt.localeCompare(a.savedAt));
        if (existing.some((version) => version.sceneHash === hash)) return null;
        if (reason === 'auto' && !isAutoVersionDue(existing[0]?.savedAt ?? null, Date.now())) {
          return null;
        }
        const entry: DocumentVersion = {
          id: crypto.randomUUID(),
          documentId,
          savedAt: now(),
          reason,
          sceneHash: hash,
          scene,
        };
        versions.push(entry);
        const { scene: _scene, ...meta } = entry;
        return meta;
      },
      async deleteVersion(versionId) {
        requireHistory();
        const index = versions.findIndex((version) => version.id === versionId);
        if (index !== -1) versions.splice(index, 1);
      },
      async deleteDocumentVersions(documentId) {
        requireHistory();
        for (let i = versions.length - 1; i >= 0; i -= 1) {
          if (versions[i]?.documentId === documentId) versions.splice(i, 1);
        }
      },
      async listDeleted() {
        requireHistory();
        return {
          folders: [...deletedFolders],
          documents: deletedDocuments.map(({ content: _content, ...meta }) => meta),
        };
      },
      async loadDeletedDocument(id) {
        requireHistory();
        const found = deletedDocuments.find((doc) => doc.id === id);
        if (!found) throw documentNotFound();
        return found;
      },
      async trashDocument(id) {
        requireHistory();
        const doc = documents.find((item) => item.id === id);
        const content = contents.get(id);
        if (!doc || !content) throw documentNotFound();
        deletedDocuments.push({ ...doc, rootFolderId: null, content, deletedAt: now() });
        await repositories.workspace.deleteDocument(id);
      },
      async trashFolder(id) {
        requireHistory();
        const removed = subtreeIds(folders, id);
        const deletedAt = now();
        for (const folder of folders.filter((item) => removed.has(item.id))) {
          deletedFolders.push({ ...folder, rootFolderId: id, deletedAt });
        }
        const docs = documents.filter((doc) => doc.folderId !== null && removed.has(doc.folderId));
        for (const doc of docs) {
          const content = contents.get(doc.id);
          if (content) deletedDocuments.push({ ...doc, rootFolderId: id, content, deletedAt });
        }
        await repositories.workspace.deleteFolder(id);
        return docs.map((doc) => doc.id);
      },
      async restoreDocument(id) {
        requireHistory();
        const index = deletedDocuments.findIndex((doc) => doc.id === id);
        const record = deletedDocuments[index];
        if (!record) throw documentNotFound();
        const folderExists = folders.some((folder) => folder.id === record.folderId);
        const restored = await repositories.workspace.createDocument({
          id: record.id,
          kind: record.kind,
          title: record.title,
          folderId: folderExists ? record.folderId : null,
          assetId: record.assetId,
          pageCount: record.pageCount,
          content: record.content,
        });
        deletedDocuments.splice(index, 1);
        return restored;
      },
      async restoreFolder(rootFolderId) {
        requireHistory();
        const targetFolders = deletedFolders.filter((item) => item.rootFolderId === rootFolderId);
        const targetDocs = deletedDocuments.filter((item) => item.rootFolderId === rootFolderId);
        if (targetFolders.length === 0) throw documentNotFound();
        const restoredFolders: FolderRecord[] = [];
        for (const folder of parentsFirst(targetFolders)) {
          const parentExists = folders.some((candidate) => candidate.id === folder.parentId);
          restoredFolders.push(
            await repositories.workspace.createFolder({
              id: folder.id,
              name: folder.name,
              parentId: parentExists ? folder.parentId : null,
            }),
          );
        }
        const restoredDocs: DocumentMeta[] = [];
        for (const doc of targetDocs) {
          restoredDocs.push(
            await repositories.workspace.createDocument({
              id: doc.id,
              kind: doc.kind,
              title: doc.title,
              folderId: doc.folderId,
              assetId: doc.assetId,
              pageCount: doc.pageCount,
              content: doc.content,
            }),
          );
        }
        for (let i = deletedFolders.length - 1; i >= 0; i -= 1) {
          if (deletedFolders[i]?.rootFolderId === rootFolderId) deletedFolders.splice(i, 1);
        }
        for (let i = deletedDocuments.length - 1; i >= 0; i -= 1) {
          if (deletedDocuments[i]?.rootFolderId === rootFolderId) deletedDocuments.splice(i, 1);
        }
        return { folders: restoredFolders, documents: restoredDocs };
      },
      async purgeDeletedDocument(id) {
        requireHistory();
        const index = deletedDocuments.findIndex((doc) => doc.id === id);
        if (index !== -1) deletedDocuments.splice(index, 1);
        await repositories.history.deleteDocumentVersions(id);
      },
      async purgeDeletedFolder(rootFolderId) {
        requireHistory();
        const docIds = deletedDocuments
          .filter((doc) => doc.rootFolderId === rootFolderId)
          .map((doc) => doc.id);
        for (let i = deletedFolders.length - 1; i >= 0; i -= 1) {
          if (deletedFolders[i]?.rootFolderId === rootFolderId) deletedFolders.splice(i, 1);
        }
        for (let i = deletedDocuments.length - 1; i >= 0; i -= 1) {
          if (deletedDocuments[i]?.rootFolderId === rootFolderId) deletedDocuments.splice(i, 1);
        }
        for (const docId of docIds) await repositories.history.deleteDocumentVersions(docId);
      },
      async emptyDeleted() {
        requireHistory();
        const docIds = deletedDocuments.map((doc) => doc.id);
        deletedFolders.length = 0;
        deletedDocuments.length = 0;
        for (const docId of docIds) await repositories.history.deleteDocumentVersions(docId);
      },
      async purgeExpired() {},
    },
  };
  return repositories;
}

function documentNotFound(): PersistenceError {
  return new PersistenceError('not-found', 'This document no longer exists.');
}
