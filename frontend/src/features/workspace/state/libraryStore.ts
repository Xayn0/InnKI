/**
 * The user's folders and documents (without content), mirrored from the active repository.
 * Renames and moves show at once and are rolled back if the repository rejects them.
 * Actions reject with the repository's error; `actions/libraryActions` reports it to the user.
 */
import { create } from 'zustand';
import {
  getRepositories,
  PersistenceError,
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
   * Moves an item to Recently deleted (or deletes directly if history is unavailable).
   * Returns the ids of all deleted documents and whether they were kept in Recently deleted.
   */
  remove(item: LibraryItem): Promise<{ deletedIds: string[]; keptInTrash: boolean }>;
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

    async remove({ type, id }) {
      if (type === 'document') {
        const keptInTrash = await whenDone(
          async ({ history, workspace }) => {
            try {
              await history.trashDocument(id);
              return true;
            } catch (error) {
              if (error instanceof PersistenceError && error.code === 'unavailable') {
                await workspace.deleteDocument(id);
                return false;
              }
              throw error;
            }
          },
          () => ({ documents: get().documents.filter((document) => document.id !== id) }),
        );
        return { deletedIds: [id], keptInTrash };
      }

      const removedFolders = subtreeIds(get().folders, id);
      const isRemoved = ({ folderId }: DocumentMeta) =>
        folderId !== null && removedFolders.has(folderId);
      const removedDocuments = get().documents.filter(isRemoved);
      const keptInTrash = await whenDone(
        async ({ history, workspace }) => {
          try {
            await history.trashFolder(id);
            return true;
          } catch (error) {
            if (error instanceof PersistenceError && error.code === 'unavailable') {
              await workspace.deleteFolder(id);
              return false;
            }
            throw error;
          }
        },
        () => ({
          folders: get().folders.filter((folder) => !removedFolders.has(folder.id)),
          documents: get().documents.filter((document) => !isRemoved(document)),
        }),
      );
      return { deletedIds: removedDocuments.map((document) => document.id), keptInTrash };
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
