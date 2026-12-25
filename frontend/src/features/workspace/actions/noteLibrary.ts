/** Gives the assistant the user's documents to choose from, for questions about more than one of them. */
import type { NoteLibrary } from '@/features/ai';
import type { DocumentMeta } from '@/services/persistence';
import { folderPath, recentDocuments } from '../model/library';
import { notebookOf } from '../model/notebooks';
import { useLibraryStore } from '../state/libraryStore';
import { usePlaceStore } from '../state/placeStore';
import { useUiStore } from '../state/uiStore';

export const noteLibrary: NoteLibrary = {
  list() {
    const { documents, folders } = useLibraryStore.getState();
    const { notebookId } = usePlaceStore.getState();
    // What belongs to the same subject comes first, but the other notebooks can help as well.
    const isElsewhere = ({ folderId }: DocumentMeta) =>
      Number(notebookOf(folders, folderId) !== notebookId);
    const sorted = recentDocuments(documents).sort((a, b) => isElsewhere(a) - isElsewhere(b));
    return sorted.map(({ id, title, kind, folderId }) => ({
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
