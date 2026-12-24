/** What users do with documents and folders. Failures are reported here, so nothing rejects. */
import { createEmptyScene, type SceneData } from '@/features/canvas/model/types';
import { importPdf } from '@/features/pdf';
import { getRepositories, type DocumentContent, type DocumentMeta } from '@/services/persistence';
import { toast } from '@/shared/ui';
import { errorMessage } from '../lib/errorMessage';
import { isStillHere } from '../lib/isStillHere';
import { uniqueName, type LibraryItem } from '../model/library';
import { listNames } from '../model/moving';
import { discardSession, saveOpenSessions } from '../sessions/sessionStore';
import { useEditorStore } from '../state/editorStore';
import { useExplorerStore } from '../state/explorerStore';
import { useLibraryStore } from '../state/libraryStore';
import { usePanelStore } from '../state/panelStore';
import { useUiStore } from '../state/uiStore';

export async function createDraft(folderId: string | null = null): Promise<void> {
  const draft = await addDraft('Untitled', folderId, async () => createEmptyScene());
  if (draft) openInEditor(draft.id);
}

/** Creates a draft without opening it. A number is added to a title that is already taken. */
export async function addDraft(
  title: string,
  folderId: string | null,
  createScene: () => Promise<SceneData>,
): Promise<DocumentMeta | null> {
  let draft: DocumentMeta | null = null;
  const repositories = getRepositories();
  await attempt('Could not create a draft', async () => {
    const content = newContent(await createScene());
    if (!isStillHere(repositories)) return;
    const { documents, createDocument } = useLibraryStore.getState();
    const titles = documents.map((document) => document.title);
    draft = await createDocument({
      kind: 'draft',
      title: uniqueName(title, titles),
      folderId,
      content,
    });
    revealFolder(folderId);
  });
  return draft;
}

/** Creates a folder and lets the user type its name right away. */
export async function createFolder(parentId: string | null = null): Promise<void> {
  const siblings = useLibraryStore.getState().folders.filter((f) => f.parentId === parentId);
  const name = uniqueName(
    'New folder',
    siblings.map((folder) => folder.name),
  );
  await attempt('Could not create a folder', async () => {
    const folder = await useLibraryStore.getState().createFolder(name, parentId);
    revealFolder(parentId);
    usePanelStore.getState().setPanelOpen('sidebar', true);
    useUiStore.getState().startRenaming({ itemId: folder.id, place: 'explorer' });
  });
}

/** Imports the files one after the other and opens each as soon as it is ready. */
export async function uploadPdfs(files: File[], folderId: string | null = null): Promise<void> {
  for (const file of files) await uploadPdf(file, folderId);
}

async function uploadPdf(file: File, folderId: string | null): Promise<void> {
  const toastId = toast.info(`Adding “${file.name}”…`, { duration: Infinity });
  const repositories = getRepositories();
  const { assets } = repositories;
  try {
    const { assetId, title, pageCount, scene } = await importPdf(file, assets);
    try {
      if (!isStillHere(repositories)) throw new Error('The user has signed in or out.');
      const document = await useLibraryStore.getState().createDocument({
        kind: 'pdf',
        title,
        folderId,
        assetId,
        pageCount,
        content: newContent(scene),
      });
      revealFolder(folderId);
      openInEditor(document.id);
    } catch (error) {
      // Without a document, nothing refers to the stored file.
      await assets.delete(assetId).catch(() => {});
      throw error;
    }
    toast.dismiss(toastId);
  } catch (error) {
    if (!isStillHere(repositories)) {
      // Without the name, because someone else may be in front of the screen now.
      toast.info('A PDF was not added', {
        id: toastId,
        description: 'You signed in or out before it was stored. Add it again.',
      });
      return;
    }
    toast.error(`Could not add “${file.name}”`, {
      id: toastId,
      description: errorMessage(error, 'Something went wrong. Try again.'),
    });
  }
}

export async function renameItem(item: LibraryItem, input: string): Promise<void> {
  const name = input.trim();
  if (name === '' || name === item.name) return;
  await attempt(`Could not rename “${item.name}”`, () =>
    useLibraryStore.getState().rename(item, name),
  );
}

/** Deletes the items one after the other. A folder takes its content with it. */
export async function deleteItems(items: LibraryItem[]): Promise<void> {
  // A picture that was just copied to another document must not be deleted along with this one.
  await saveOpenSessions();
  const failed: LibraryItem[] = [];
  let firstError: unknown;
  for (const item of items) {
    try {
      const deleted = await useLibraryStore.getState().remove(item);
      deleted.forEach(discardSession);
      const remaining = useLibraryStore.getState().documents.map(({ id }) => id);
      useEditorStore.getState().retain(new Set(remaining));
    } catch (error) {
      firstError ??= error;
      failed.push(item);
    }
  }
  if (useExplorerStore.getState().isChoosing) useExplorerStore.getState().clear();
  if (failed.length > 0) {
    toast.error(`Could not delete ${listNames(failed)}`, {
      description: errorMessage(firstError, 'Something went wrong. Try again.'),
    });
  }
}

/** Opens a document and, on narrow screens, closes the drawer that covers it. */
export function openInEditor(documentId: string): void {
  useEditorStore.getState().open(documentId);
  usePanelStore.setState({ drawer: null });
}

function newContent(scene: SceneData): DocumentContent {
  return { scene, camera: null, thread: [] };
}

function revealFolder(folderId: string | null): void {
  if (folderId !== null) usePanelStore.getState().setFolderExpanded(folderId, true);
}

async function attempt(failure: string, task: () => Promise<void>): Promise<void> {
  try {
    await task();
  } catch (error) {
    toast.error(failure, { description: errorMessage(error, 'Something went wrong. Try again.') });
  }
}
