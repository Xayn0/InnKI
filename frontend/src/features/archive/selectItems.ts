/**
 * Chooses which folders and documents go into an archive. Somebody else may read it, so it must not even
 * tell the names of the folders around them, or fields that a storage has added. Pure.
 */
import { subtreeIds, type DocumentMeta, type FolderRecord } from '@/services/persistence';

export interface ArchiveSelection {
  documentIds?: readonly string[];
  /** With everything that is in these folders. */
  folderIds?: readonly string[];
}

export interface SelectedItems {
  folders: FolderRecord[];
  documents: DocumentMeta[];
}

/** Without a selection, everything is chosen. What was chosen itself is at the top level afterwards. */
export function selectForArchive(
  { folders, documents }: SelectedItems,
  selection?: ArchiveSelection,
): SelectedItems {
  if (!selection) {
    return { folders: folders.map(knownFolderFields), documents: documents.map(knownFields) };
  }

  const chosenFolders = new Set(
    selection.folderIds?.flatMap((folderId) => [...subtreeIds(folders, folderId)]),
  );
  const chosenDocuments = new Set(selection.documentIds);
  const chosenOrNull = (folderId: string | null) =>
    folderId !== null && chosenFolders.has(folderId) ? folderId : null;
  return {
    folders: folders
      .filter(({ id }) => chosenFolders.has(id))
      .map((folder) => ({
        ...knownFolderFields(folder),
        parentId: chosenOrNull(folder.parentId),
      })),
    documents: documents
      .map((document) => ({ ...knownFields(document), folderId: chosenOrNull(document.folderId) }))
      .filter(({ id, folderId }) => folderId !== null || chosenDocuments.has(id)),
  };
}

function knownFolderFields({ id, parentId, name, createdAt, updatedAt }: FolderRecord) {
  return { id, parentId, name, createdAt, updatedAt };
}

function knownFields(document: DocumentMeta): DocumentMeta {
  const { id, folderId, kind, title, createdAt, updatedAt, assetId, pageCount } = document;
  return { id, folderId, kind, title, createdAt, updatedAt, assetId, pageCount };
}
