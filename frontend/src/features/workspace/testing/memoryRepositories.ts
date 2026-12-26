/** Repositories that live in memory, so tests can switch accounts and make saving fail. */
import { createEmptyScene } from '@/features/canvas/model/types';
import {
  PersistenceError,
  type DeletedItems,
  type DocumentContent,
  type DocumentMeta,
  type FolderRecord,
  type NewVersion,
  type Repositories,
  type StudyBreak,
  type StudySession,
} from '@/services/persistence';

export interface MemoryRepositories extends Repositories {
  contents: Map<string, DocumentContent>;
  /** Everything that was sent to the version history, oldest first. */
  versions: NewVersion[];
  deleted: DeletedItems;
  sessions: StudySession[];
  breaks: StudyBreak[];
  /** While true, every save and every load of the lists is rejected. */
  isOffline: boolean;
  /** While true, the version history and Recently deleted take nothing. */
  isHistoryUnavailable: boolean;
  /** Adds a document without going through the app. */
  seed(id: string, content?: Partial<DocumentContent>): void;
}

export function createMemoryRepositories(mode: Repositories['mode']): MemoryRepositories {
  const contents = new Map<string, DocumentContent>();
  const versions: NewVersion[] = [];
  const deleted: DeletedItems = { folders: [], documents: [] };
  let documents: DocumentMeta[] = [];
  let folders: FolderRecord[] = [];
  const now = () => new Date().toISOString();

  const requireConnection = () => {
    if (repositories.isOffline) throw new PersistenceError('network', 'You are offline.');
  };
  const requireHistory = () => {
    requireConnection();
    if (repositories.isHistoryUnavailable) throw new PersistenceError('unavailable', 'No room.');
  };

  const repositories: MemoryRepositories = {
    mode,
    contents,
    versions,
    deleted,
    sessions: [],
    breaks: [],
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
        folders = folders.filter((folder) => folder.id !== id);
        documents = documents.filter((document) => document.folderId !== id);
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

    study: {
      async listSessions() {
        requireConnection();
        return repositories.sessions;
      },
      async addSession(session) {
        requireConnection();
        repositories.sessions = [...repositories.sessions, session];
      },
      async updateSession(id, patch) {
        requireConnection();
        repositories.sessions = repositories.sessions.map((session) =>
          session.id === id ? { ...session, ...patch } : session,
        );
      },
      async recordStudied(id, studiedSeconds) {
        requireConnection();
        repositories.sessions = repositories.sessions.map((session) =>
          session.id === id ? { ...session, studiedSeconds } : session,
        );
      },
      async deleteSession(id) {
        requireConnection();
        repositories.sessions = repositories.sessions.filter((session) => session.id !== id);
      },
      async listBreaks() {
        requireConnection();
        return repositories.breaks;
      },
      async addBreak(studyBreak) {
        requireConnection();
        repositories.breaks = [...repositories.breaks, studyBreak];
      },
      async recordBreak(id, durationSeconds) {
        requireConnection();
        repositories.breaks = repositories.breaks.map((studyBreak) =>
          studyBreak.id === id
            ? {
                ...studyBreak,
                durationSeconds: Math.max(studyBreak.durationSeconds, durationSeconds),
              }
            : studyBreak,
        );
      },
      async updateBreakTarget(id, targetSeconds) {
        requireConnection();
        repositories.breaks = repositories.breaks.map((studyBreak) =>
          studyBreak.id === id ? { ...studyBreak, targetSeconds } : studyBreak,
        );
      },
      async deleteBreak(id) {
        requireConnection();
        repositories.breaks = repositories.breaks.filter((studyBreak) => studyBreak.id !== id);
      },
    },

    history: {
      async saveVersion(version) {
        requireHistory();
        versions.push(version);
      },
      async listDeleted() {
        requireHistory();
        return deleted;
      },
      async trashDocument(id) {
        requireHistory();
        const document = documents.find((candidate) => candidate.id === id);
        if (!document) throw documentNotFound();
        deleted.documents.push({ ...document, rootFolderId: null, deletedAt: now() });
        await repositories.workspace.deleteDocument(id);
      },
      async trashFolder(id) {
        requireHistory();
        const folder = folders.find((candidate) => candidate.id === id);
        if (!folder) throw documentNotFound();
        deleted.folders.push({ ...folder, rootFolderId: id, deletedAt: now() });
        await repositories.workspace.deleteFolder(id);
      },
      async purgeExpired() {},
      listVersions: notNeeded,
      loadVersion: notNeeded,
      deleteVersion: notNeeded,
      deleteDocumentVersions: notNeeded,
      restoreDeleted: notNeeded,
      purgeDeleted: notNeeded,
      emptyDeleted: notNeeded,
    },
  };
  return repositories;
}

function documentNotFound(): PersistenceError {
  return new PersistenceError('not-found', 'This document no longer exists.');
}

async function notNeeded(): Promise<never> {
  throw new Error('No test has needed this so far.');
}
