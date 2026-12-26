import { readScene } from '@/features/canvas';
import { createEmptyScene, type SceneData } from '@/features/canvas/model/types';
import { importPdf } from '@/features/pdf';
import {
  getRepositories,
  type DocumentContent,
  type DocumentMeta,
  type DocumentVersion,
} from '@/services/persistence';
import { toast } from '@/shared/ui';
import { errorMessage, isStillHere } from '../lib/workspaceUtils';
import { uniqueName, type LibraryItem } from '../model/library';
import { ensureSession } from '../sessions/sessionStore';
import { useLibraryStore } from '../state/libraryStore';
import { openInEditor } from '../state/navigation';
import { usePanelStore } from '../state/panelStore';
import { currentRoot } from '../state/placeStore';
import { useUiStore } from '../state/uiStore';

export async function createDraft(folderId = currentRoot()): Promise<void> {
  const draft = await addDraft('Untitled', folderId, async () => createEmptyScene());
  if (draft) openInEditor(draft.id);
}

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

export async function createFolder(parentId = currentRoot()): Promise<void> {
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

export async function uploadPdfs(files: File[], folderId = currentRoot()): Promise<void> {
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
      await assets.delete(assetId).catch(() => {});
      throw error;
    }
    toast.dismiss(toastId);
  } catch (error) {
    if (!isStillHere(repositories)) {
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
