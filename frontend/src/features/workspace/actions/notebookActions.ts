/** What users do with whole notebooks. Failures are reported here, so nothing rejects. */
import { getRepositories, type FolderRecord } from '@/services/persistence';
import { toast } from '@/shared/ui';
import { createExampleDraft } from '../example/exampleDraft';
import { errorMessage } from '../lib/errorMessage';
import { isStillHere } from '../lib/isStillHere';
import { documentItem, uniqueName } from '../model/library';
import { notebookItem } from '../model/notebooks';
import { useLibraryStore } from '../state/libraryStore';
import { openInEditor, openNotebook } from '../state/navigation';
import { renameItem } from './libraryActions';

/** Null when it failed. */
export async function createNotebook(name: string): Promise<FolderRecord | null> {
  try {
    return await useLibraryStore.getState().createFolder(name.trim(), null);
  } catch (error) {
    toast.error('Could not create the notebook', { description: describe(error) });
    return null;
  }
}

export async function createAndOpenNotebook(name: string): Promise<void> {
  const notebook = await createNotebook(name);
  if (notebook) openNotebook(notebook.id);
}

export function renameNotebook(id: string, name: string): Promise<void> {
  const notebook = useLibraryStore.getState().folders.find((folder) => folder.id === id);
  return notebook ? renameItem(notebookItem(notebook), name) : Promise.resolve();
}

/** Puts all loose notes into a new notebook. */
export async function collectLooseNotes(name: string): Promise<void> {
  const { documents, move } = useLibraryStore.getState();
  const loose = documents.filter(({ folderId }) => folderId === null).map(documentItem);
  const notebook = await createNotebook(name);
  if (!notebook) return;
  const results = await Promise.allSettled(loose.map((item) => move(item, notebook.id)));
  const failed = results.filter(({ status }) => status === 'rejected').length;
  if (failed > 0) {
    toast.error(`Could not move ${failed} of ${loose.length} notes`, {
      description: 'They are still among the loose notes. Check your connection and try again.',
    });
  } else {
    openNotebook(notebook.id);
  }
}

/** A notebook with one draft that shows what the app is for. */
export async function openExample(): Promise<void> {
  const repositories = getRepositories();
  try {
    const content = await createExampleDraft();
    if (!isStillHere(repositories)) return;
    const { folders, createFolder, createDocument } = useLibraryStore.getState();
    const names = folders.map(({ name }) => name);
    const notebook = await createFolder(uniqueName('Example', names), null);
    const draft = await createDocument({ ...content, folderId: notebook.id });
    openInEditor(draft.id);
  } catch (error) {
    toast.error('Could not open the example', { description: describe(error) });
  }
}

function describe(error: unknown): string {
  return errorMessage(error, 'Something went wrong. Try again.');
}
