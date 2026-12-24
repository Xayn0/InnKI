/** Gives the assistant the user's documents to choose from, for questions about more than one of them. */
import type { NoteLibrary } from '@/features/ai';
import { folderPath, recentDocuments } from '../model/library';
import { useLibraryStore } from '../state/libraryStore';
import { useUiStore } from '../state/uiStore';

export const noteLibrary: NoteLibrary = {
  list() {
    const { documents, folders } = useLibraryStore.getState();
    return recentDocuments(documents).map(({ id, title, kind, folderId }) => ({
      id,
      title,
      kind,
      folder: folderPath(folders, folderId).join(' / '),
    }));
  },

  choose(notes) {
    return new Promise((resolve) => {
      useUiStore.getState().openDialog({ type: 'choose-note', notes, onChoose: resolve });
    });
  },
};
