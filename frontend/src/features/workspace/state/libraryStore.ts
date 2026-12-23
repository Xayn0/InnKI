/**
 * The user's folders and documents (without content), mirrored from the active repository.
 * Renames and moves show at once and are rolled back if the repository rejects them.
 * Actions reject with the repository's error; `actions/libraryActions` reports it to the user.
 */
import { create } from 'zustand';
import {
  getRepositories,
  type CreateDocumentInput,
  type DocumentMeta,
  type FolderRecord,
  type Repositories,
} from '@/services/persistence';
import { folderSubtree, mergeFetched, type LibraryItem } from '../model/library';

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
  /** Returns the ids of all deleted documents: a folder takes its content with it. */
  remove(item: LibraryItem): Promise<string[]>;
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

  async function updateFolder(id: string, change: FolderChange, previous: FolderChange) {
    set(({ folders }) => ({ folders: patch(folders, id, change) }));
    try {
      await getRepositories().workspace.updateFolder(id, change);
    } catch (error) {
      set(({ folders }) => ({ folders: patch(folders, id, previous) }));
      throw error;
    }
  }

  async function updateDocument(id: string, change: DocumentChange, previous: DocumentChange) {
    set(({ documents }) => ({ documents: patch(documents, id, change) }));
    try {
      await getRepositories().workspace.updateDocumentMeta(id, change);
    } catch (error) {
      set(({ documents }) => ({ documents: patch(documents, id, previous) }));
      throw error;
    }
  }

  return {
    status: 'loading',
    folders: [],
    documents: [],

    async reload() {
      const before = get();
      await whenDone(
        ({ workspace }) => Promise.all([workspace.listFolders(), workspace.listDocuments()]),
        ([folders, documents]) => ({
          folders: mergeFetched(before.folders, get().folders, folders),
          documents: mergeFetched(before.documents, get().documents, documents),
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
        await whenDone(
          ({ workspace }) => workspace.deleteDocument(id),
          () => ({ documents: get().documents.filter((document) => document.id !== id) }),
        );
        return [id];
      }

      const removedFolders = folderSubtree(get().folders, id);
      const isRemoved = ({ folderId }: DocumentMeta) =>
        folderId !== null && removedFolders.has(folderId);
      const removedDocuments = get().documents.filter(isRemoved);
      await whenDone(
        ({ workspace }) => workspace.deleteFolder(id),
        () => ({
          folders: get().folders.filter((folder) => !removedFolders.has(folder.id)),
          documents: get().documents.filter((document) => !isRemoved(document)),
        }),
      );
      return removedDocuments.map((document) => document.id);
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
