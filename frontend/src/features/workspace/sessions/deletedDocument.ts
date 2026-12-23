/** Tells the user that an open document was deleted elsewhere, and offers to keep their copy. */
import type { DocumentContent, DocumentMeta } from '@/services/persistence';
import { toast } from '@/shared/ui';
import { errorMessage } from '../lib/errorMessage';
import { useEditorStore } from '../state/editorStore';
import { useLibraryStore } from '../state/libraryStore';

export function offerDeletedDocument(document: DocumentMeta, content?: DocumentContent): void {
  // The file of a PDF is deleted along with it, so there would be no pages to write on.
  const canRestore = content !== undefined && document.kind === 'draft';
  toast.info(`“${document.title}” was deleted in another window or on another device`, {
    duration: Infinity,
    action: canRestore
      ? { label: 'Keep a copy', onClick: () => void restore(document.title, content) }
      : undefined,
  });
}

async function restore(title: string, content: DocumentContent): Promise<void> {
  try {
    const draft = await useLibraryStore
      .getState()
      .createDocument({ kind: 'draft', title, folderId: null, content });
    useEditorStore.getState().open(draft.id);
  } catch (error) {
    toast.error(`Could not keep “${title}”`, {
      description: errorMessage(error, 'Something went wrong. Try again.'),
      duration: Infinity,
      action: { label: 'Try again', onClick: () => void restore(title, content) },
    });
  }
}
