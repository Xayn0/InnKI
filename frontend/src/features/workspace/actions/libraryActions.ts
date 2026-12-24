/** What users do with documents and folders. Failures are reported here, so nothing rejects. */
import { readScene } from '@/features/canvas';
import { createEmptyScene, type SceneData } from '@/features/canvas/model/types';
import { refreshTrashCount } from '@/features/history';
import { importPdf } from '@/features/pdf';
import {
  getRepositories,
  type DocumentContent,
  type DocumentMeta,
  type DocumentVersion,
} from '@/services/persistence';
import { toast } from '@/shared/ui';
import { errorMessage } from '../lib/errorMessage';
import { isStillHere } from '../lib/isStillHere';
import { uniqueName, type LibraryItem } from '../model/library';
import { describeItems, listNames } from '../model/moving';
import { discardSession, ensureSession, saveOpenSessions } from '../sessions/sessionStore';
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

const DELETE_TOAST_ID = 'delete-items';

/** Clears the deletion toast before another confirm dialog opens over it. */
export function dismissDeleteMessage(): void {
  toast.dismiss(DELETE_TOAST_ID);
}

/** Moves items into Recently deleted one after the other. A folder takes its content with it. */
export async function deleteItems(items: LibraryItem[]): Promise<void> {
  // A picture that was just copied to another document must not be deleted along with this one.
  await saveOpenSessions();
  const succeeded: LibraryItem[] = [];
  const failed: LibraryItem[] = [];
  let keptInTrash = false;
  let firstError: unknown;
  for (const item of items) {
    try {
      const { deletedIds, keptInTrash: trashed } = await useLibraryStore.getState().remove(item);
      deletedIds.forEach(discardSession);
      const remaining = useLibraryStore.getState().documents.map(({ id }) => id);
      useEditorStore.getState().retain(new Set(remaining));
      succeeded.push(item);
      if (trashed) keptInTrash = true;
    } catch (error) {
      firstError ??= error;
      failed.push(item);
    }
  }
  if (useExplorerStore.getState().isChoosing) useExplorerStore.getState().clear();
  if (keptInTrash) void refreshTrashCount();
  if (succeeded.length > 0 && failed.length === 0) {
    toast.info(`Deleted ${describeItems(succeeded)}`, {
      id: DELETE_TOAST_ID,
      description: keptInTrash
        ? `You can restore ${succeeded.length === 1 ? 'it' : 'them'} from Recently deleted for 30 days.`
        : undefined,
      action: keptInTrash
        ? {
            label: 'Recently deleted',
            onClick: () => {
              dismissDeleteMessage();
              useUiStore.getState().openDialog({ type: 'recently-deleted' });
            },
          }
        : undefined,
    });
  }
  if (failed.length > 0) {
    toast.error(`Could not delete ${listNames(failed)}`, {
      id: DELETE_TOAST_ID,
      description: errorMessage(firstError, 'Something went wrong. Try again.'),
    });
  }
}

/** Restores a stored version onto the document as one undoable step, preserving its AI chat. */
export async function restoreDocumentVersion(
  documentId: string,
  version: DocumentVersion,
): Promise<void> {
  openInEditor(documentId);
  const session = await ensureSession(documentId);
  await session.restoreScene(version.scene);
  toast.success('Version restored', {
    description: 'Use Undo if you want to go back.',
  });
}

/** Opens a stored version as a separate new document in the same folder without changing the original. */
export async function openVersionAsNewDraft(
  source: DocumentMeta,
  version: DocumentVersion,
): Promise<void> {
  const scene = readScene(version.scene);
  const isPdfCopy =
    source.kind === 'pdf' &&
    source.assetId !== undefined &&
    Object.values(scene.elements).some((element) => element.type === 'pdf-page');
  const { documents, createDocument } = useLibraryStore.getState();
  const title = uniqueName(
    `${source.title} (copy)`,
    documents.map((document) => document.title),
  );
  const created = await createDocument({
    kind: isPdfCopy ? 'pdf' : 'draft',
    title,
    folderId: source.folderId,
    assetId: isPdfCopy ? source.assetId : undefined,
    pageCount: isPdfCopy ? source.pageCount : undefined,
    content: newContent(scene),
    copyOf: source.id,
  });
  revealFolder(source.folderId);
  openInEditor(created.id);
  toast.success(`Opened “${created.title}”`);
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
