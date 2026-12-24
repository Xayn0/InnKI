/** Recently deleted as the user sees it: what they deleted is one entry, with everything that was in it. */
import type { DeletedDocument, DeletedItems } from '@/services/persistence';

interface EntryBase {
  id: string;
  name: string;
  deletedAt: string;
}

export interface DeletedDocumentEntry extends EntryBase {
  type: 'document';
  document: DeletedDocument;
}

export interface DeletedFolderEntry extends EntryBase {
  type: 'folder';
  /** Also those in its subfolders. */
  documents: DeletedDocument[];
}

export type DeletedEntry = DeletedDocumentEntry | DeletedFolderEntry;

/** Newest first. */
export function toEntries({ folders, documents }: DeletedItems): DeletedEntry[] {
  const roots = folders.filter(({ id, rootFolderId }) => id === rootFolderId);
  const rootIds = new Set<string | null>(roots.map(({ id }) => id));
  const entries: DeletedEntry[] = [
    ...roots.map(({ id, name, deletedAt }): DeletedFolderEntry => ({
      type: 'folder',
      id,
      name,
      deletedAt,
      documents: documents.filter(({ rootFolderId }) => rootFolderId === id),
    })),
    // One whose folder is not there is on its own.
    ...documents.filter(({ rootFolderId }) => !rootIds.has(rootFolderId)).map(toDocumentEntry),
  ];
  return entries.toSorted((a, b) => b.deletedAt.localeCompare(a.deletedAt));
}

export function toDocumentEntry(document: DeletedDocument): DeletedDocumentEntry {
  const { id, title, deletedAt } = document;
  return { type: 'document', id, name: title, deletedAt, document };
}
