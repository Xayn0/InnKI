/**
 * Workspace actions for sharing documents or folders as a `.innki` file and opening shared files
 * or downloads into the library. Reports everything via toasts and never rejects.
 */
import {
  ARCHIVE_ACCEPT,
  isArchiveFile,
  openArchiveFile,
  shareAsFile,
  type ArchiveSelection,
} from '@/features/archive';
import { subtreeIds } from '@/services/persistence';
import { pickFiles } from '@/shared/lib/pickFiles';
import { toast } from '@/shared/ui';
import { documentItem, type LibraryItem } from '../model/library';
import { topmostItems } from '../model/moving';
import { saveOpenSessions } from '../sessions/sessionStore';
import { useExplorerStore } from '../state/explorerStore';
import { useLibraryStore } from '../state/libraryStore';
import { usePanelStore } from '../state/panelStore';
import { openInEditor, uploadPdfs } from './libraryActions';

/** Opens the system file picker for `.innki` and `.zip` files. Call directly from a user gesture. */
export function pickArchiveFiles(onPick: (files: File[]) => void): void {
  pickFiles({ accept: ARCHIVE_ACCEPT, multiple: true }, onPick);
}

/** Shares one open document as `<title>.innki`. */
export async function shareDocument(documentId: string): Promise<void> {
  const document = useLibraryStore.getState().documents.find(({ id }) => id === documentId);
  if (!document) return;
  await shareItems([documentItem(document)]);
}

/** Shares one document, one folder, or several selected explorer items as one `.innki` file. */
export async function shareItems(items: LibraryItem[]): Promise<void> {
  if (items.length === 0) return;
  const { folders, documents } = useLibraryStore.getState();
  const topmost = topmostItems(items, folders);
  const folderIds = topmost.filter((item) => item.type === 'folder').map(({ id }) => id);
  const documentIds = topmost.filter((item) => item.type === 'document').map(({ id }) => id);

  const includedFolderIds = new Set<string>();
  for (const folderId of folderIds) {
    for (const id of subtreeIds(folders, folderId)) includedFolderIds.add(id);
  }
  const hasDocuments =
    documentIds.length > 0 ||
    documents.some(({ folderId }) => folderId !== null && includedFolderIds.has(folderId));
  if (!hasDocuments) {
    toast.info('Nothing to share — this folder has no documents.');
    return;
  }

  // Save open tabs first so recent ink, text and conversations are in the repository.
  await saveOpenSessions();
  const selection: ArchiveSelection = { folderIds, documentIds };
  const [single] = topmost;
  const suggestedName =
    topmost.length === 1 && single ? single.name : `InnKI (${topmost.length} items)`;
  await shareAsFile(selection, suggestedName);
  if (useExplorerStore.getState().isChoosing) useExplorerStore.getState().clear();
}

/**
 * Opens dropped or picked files into `folderId` (null = top level). `.innki` and `.zip` files are
 * opened as InnKI archives; when `includePdfs` is true, other files go to `uploadPdfs`.
 */
export async function openFiles(
  files: File[],
  folderId: string | null = null,
  { includePdfs = false }: { includePdfs?: boolean } = {},
): Promise<void> {
  const archives = files.filter(isArchiveFile);
  const others = files.filter((file) => !isArchiveFile(file));

  for (const file of archives) {
    const parentFolderName =
      folderId === null
        ? null
        : (useLibraryStore.getState().folders.find(({ id }) => id === folderId)?.name ?? null);
    const result = await openArchiveFile(file, { parentFolderId: folderId, parentFolderName });
    if (!result) continue;
    await useLibraryStore.getState().reload();
    if (folderId !== null) usePanelStore.getState().setFolderExpanded(folderId, true);
    const [singleDoc] = result.documents;
    if (result.folders.length === 0 && result.documents.length === 1 && singleDoc) {
      openInEditor(singleDoc.id);
    }
  }

  if (includePdfs && others.length > 0) {
    await uploadPdfs(others, folderId);
  }
}
