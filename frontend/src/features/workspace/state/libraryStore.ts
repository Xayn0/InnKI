/**
 * The user's folders and documents (without content), mirrored from the active repository.
 * Renames and moves show at once and are rolled back if the repository rejects them.
 * Actions reject with the repository's error; `actions/libraryActions` reports it to the user.
 */
import { create } from 'zustand';
import {
  getRepositories,
  subtreeIds,
  type CreateDocumentInput,
  type DocumentMeta,
  type FolderRecord,
  type Repositories,
  type WorkspaceRepository,
} from '@/services/persistence';
import { mergeFetched, type LibraryItem } from '../model/library';

interface LibraryState {
  /** `loading` covers startup and switching between guest and account. */
  status: 'loading' | 'ready' | 'failed';
  folders: FolderRecord[];
  documents: DocumentMeta[];

  /** Replaces the lists with what the active repository has. */
  reload(): Promise<void>;
  createDocument(input: CreateDocumentInput): Promise<DocumentMeta>;
  createFolder(name: string, parentId: string | null): Promise<FolderRecord>;
  rename(item: LibraryItem, name: string): Promise<void>;
  move(item: LibraryItem, folderId: string | null): Promise<void>;
  /**
   * Moves an item to Recently deleted, or deletes it for good. Returns the ids of all documents that went
   * with it.
   */
  remove(item: LibraryItem, how: 'can-be-restored' | 'for-good'): Promise<string[]>;
  /** Takes a document off the list that is already gone from the repository. */
  forget(documentId: string): void;
  /** Moves the document to the top of "recently edited" lists. */
  noteEdit(documentId: string): void;
}

export const useLibraryStore = create<LibraryState>()((set, get) => {
  /** Applies `change` only if the user did not sign in or out while `request` was running. */
  async function whenDone<T>(
    request: (repositories: Repositories) => Promise<T>,
    change: (result: T) => Partial<LibraryState>,
  ): Promise<T> {
    const repositories = getRepositories();
    const result = await request(repositories);
    if (getRepositories().workspace === repositories.workspace) set(change(result));
    return result;
  }

  type FolderChange = Partial<Pick<FolderRecord, 'name' | 'parentId'>>;
  type DocumentChange = Partial<Pick<DocumentMeta, 'title' | 'folderId'>>;

  /** The running save of each item. A later one waits, so that it cannot be overtaken. */
  const saves = new Map<string, Promise<void>>();
  async function saveInOrder(
    id: string,
    save: (repository: WorkspaceRepository) => Promise<void>,
  ): Promise<void> {
    const { workspace } = getRepositories();
    const running = saves.get(id) ?? Promise.resolve();
    const next = running.catch(() => {}).then(() => save(workspace));
    saves.set(id, next);
    try {
      await next;
    } finally {
      if (saves.get(id) === next) saves.delete(id);
    }
  }

  async function updateFolder(id: string, change: FolderChange, previous: FolderChange) {
    set(({ folders }) => ({ folders: patch(folders, id, change) }));
    try {
      await saveInOrder(id, (workspace) => workspace.updateFolder(id, change));
    } catch (error) {
      set(({ folders }) => ({ folders: takeBack(folders, id, change, previous) }));
      throw error;
    }
  }

  async function updateDocument(id: string, change: DocumentChange, previous: DocumentChange) {
    set(({ documents }) => ({ documents: patch(documents, id, change) }));
    try {
      await saveInOrder(id, (workspace) => workspace.updateDocumentMeta(id, change));
    } catch (error) {
      set(({ documents }) => ({ documents: takeBack(documents, id, change, previous) }));
      throw error;
    }
  }

  return {
    status: 'loading',
    folders: [],
    documents: [],

    async reload() {
      const before = get();
      const savingIds = new Set(saves.keys());
      await whenDone(
        ({ workspace }) => Promise.all([workspace.listFolders(), workspace.listDocuments()]),
        ([folders, documents]) => ({
          folders: mergeFetched(before.folders, get().folders, folders, savingIds),
          documents: mergeFetched(before.documents, get().documents, documents, savingIds),
        }),
      );
    },

    createDocument(input) {
      return whenDone(
        ({ workspace }) => workspace.createDocument(input),
        (document) => ({ documents: [...get().documents, document] }),
      );
    },

    createFolder(name, parentId) {
      return whenDone(
        ({ workspace }) => workspace.createFolder({ name, parentId }),
        (folder) => ({ folders: [...get().folders, folder] }),
      );
    },

    rename({ type, id, name: oldName }, name) {
      return type === 'folder'
        ? updateFolder(id, { name }, { name: oldName })
        : updateDocument(id, { title: name }, { title: oldName });
    },

    move({ type, id, parentId: oldFolderId }, folderId) {
      return type === 'folder'
        ? updateFolder(id, { parentId: folderId }, { parentId: oldFolderId })
        : updateDocument(id, { folderId }, { folderId: oldFolderId });
    },

    async remove({ type, id }, how) {
      const folderIds = type === 'folder' ? subtreeIds(get().folders, id) : new Set<string>();
      const isRemoved = (document: DocumentMeta) =>
        document.id === id || (document.folderId !== null && folderIds.has(document.folderId));
      const removedIds = get()
        .documents.filter(isRemoved)
        .map((document) => document.id);
      await whenDone(
        ({ history, workspace }) => {
          if (how === 'for-good') {
            return type === 'folder' ? workspace.deleteFolder(id) : workspace.deleteDocument(id);
          }
          return type === 'folder' ? history.trashFolder(id) : history.trashDocument(id);
        },
        () => ({
          folders: get().folders.filter((folder) => !folderIds.has(folder.id)),
          documents: get().documents.filter((document) => !isRemoved(document)),
        }),
      );
      return removedIds;
    },

    forget(documentId) {
      set({ documents: get().documents.filter(({ id }) => id !== documentId) });
    },

    noteEdit(documentId) {
      set({
        documents: patch(get().documents, documentId, { updatedAt: new Date().toISOString() }),
      });
    },
  };
});

export function documentTitle(documentId: string): string {
  const { documents } = useLibraryStore.getState();
  return documents.find(({ id }) => id === documentId)?.title ?? 'Untitled';
}

function patch<T extends { id: string }>(
  records: T[],
  id: string,
  changes: Partial<NoInfer<T>>,
): T[] {
  return records.map((record) => (record.id === id ? { ...record, ...changes } : record));
}

/** Undoes a change, unless the user has changed the same thing again in the meantime. */
function takeBack<T extends { id: string }>(
  records: T[],
  id: string,
  change: Partial<NoInfer<T>>,
  previous: Partial<NoInfer<T>>,
): T[] {
  const record = records.find((candidate) => candidate.id === id);
  const keys = Object.keys(change) as Array<keyof T>;
  const isCurrent = record !== undefined && keys.every((key) => record[key] === change[key]);
  return isCurrent ? patch(records, id, previous) : records;
}
