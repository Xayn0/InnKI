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
import {
  importOneNoteFiles,
  isDirectOneNoteFile,
  isOneNoteZip,
  isZipFile,
  type ImportSummary,
} from '@/features/onenote';
import { subtreeIds } from '@/services/persistence';
import { pickFiles } from '@/shared/lib/pickFiles';
import { toast } from '@/shared/ui';
import { documentItem, type LibraryItem } from '../model/library';
import { topmostItems } from '../model/moving';
import { saveOpenSessions } from '../sessions/sessionStore';
import { useExplorerStore } from '../state/explorerStore';
import { useLibraryStore } from '../state/libraryStore';
import { openInEditor } from '../state/navigation';
import { usePanelStore } from '../state/panelStore';
import { currentRoot } from '../state/placeStore';
import { uploadPdfs } from './libraryActions';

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

/** Refreshes the explorer after a OneNote import, expands the imported folder and opens its first draft. */
export async function finishOneNoteImport(
  summary: ImportSummary,
  parentFolderId: string | null = null,
): Promise<void> {
  await useLibraryStore.getState().reload();
  if (parentFolderId !== null) usePanelStore.getState().setFolderExpanded(parentFolderId, true);
  for (const id of summary.expandedFolderIds) {
    usePanelStore.getState().setFolderExpanded(id, true);
  }
  if (summary.firstDocumentId !== null) openInEditor(summary.firstDocumentId);
}

/**
 * Opens dropped or picked files into `folderId`, by default the open notebook. On the dashboard, folders
 * become notebooks (null = top level). `.one`, `.onepkg`, and OneNote
 * `.zip` exports go to the OneNote importer; `.innki` and InnKI `.zip` files open as archives; when
 * `includePdfs` is true, other files go to `uploadPdfs`.
 */
export async function openFiles(
  files: File[],
  folderId = currentRoot(),
  { includePdfs = false }: { includePdfs?: boolean } = {},
): Promise<void> {
  const onenoteFiles: File[] = [];
  const archives: File[] = [];
  const others: File[] = [];

  for (const file of files) {
    if (isDirectOneNoteFile(file)) {
      onenoteFiles.push(file);
    } else if (isZipFile(file) && (await isOneNoteZip(file))) {
      onenoteFiles.push(file);
    } else if (isArchiveFile(file)) {
      archives.push(file);
    } else {
      others.push(file);
    }
  }

  if (onenoteFiles.length > 0) {
    await importOneNoteFiles(onenoteFiles, {
      parentFolderId: folderId,
      onImported: (summary) => finishOneNoteImport(summary, folderId),
    });
  }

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
