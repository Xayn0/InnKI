import type { DocumentMeta, FolderRecord } from '@/services/persistence';
import { explorerRows, type ExplorerRow, type LibraryItem } from './library';

export const LOOSE_NOTES = 'loose';
export const LOOSE_NOTES_NAME = 'Loose notes';

export interface NotebookSummary {
  id: string;
  name: string;
  documentCount: number;

  updatedAt: string;
}

export function rootFolderOf(notebookId: string): string | null {
  return notebookId === LOOSE_NOTES ? null : notebookId;
}

export function notebookOf(folders: readonly FolderRecord[], folderId: string | null): string {
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  let notebookId = LOOSE_NOTES;

  const seen = new Set<string>();
  for (let id = folderId; id !== null && !seen.has(id); id = byId.get(id)?.parentId ?? null) {
    seen.add(id);
    notebookId = id;
  }
  return notebookId;
}

export function documentsIn(
  notebookId: string,
  folders: readonly FolderRecord[],
  documents: readonly DocumentMeta[],
): DocumentMeta[] {
  return documents.filter(({ folderId }) => notebookOf(folders, folderId) === notebookId);
}

export function notebookRows(
  notebookId: string,
  folders: FolderRecord[],
  documents: DocumentMeta[],
  expandedFolders: ReadonlySet<string>,
): ExplorerRow[] {
  const shown = notebookId === LOOSE_NOTES ? [] : folders;
  return explorerRows(shown, documents, expandedFolders, rootFolderOf(notebookId));
}

export function listNotebooks(
  folders: readonly FolderRecord[],
  documents: readonly DocumentMeta[],
): NotebookSummary[] {
  const notebooks = new Map<string, NotebookSummary>();
  for (const { id, name, parentId, updatedAt } of folders) {
    if (parentId === null) notebooks.set(id, { id, name, updatedAt, documentCount: 0 });
  }
  const loose = { id: LOOSE_NOTES, name: LOOSE_NOTES_NAME, updatedAt: '', documentCount: 0 };
  for (const { folderId, updatedAt } of documents) {
    const id = notebookOf(folders, folderId);
    const notebook = notebooks.get(id) ?? loose;
    notebooks.set(notebook.id, {
      ...notebook,
      documentCount: notebook.documentCount + 1,
      updatedAt: updatedAt > notebook.updatedAt ? updatedAt : notebook.updatedAt,
    });
  }
  const isLoose = ({ id }: NotebookSummary) => Number(id === LOOSE_NOTES);
  return [...notebooks.values()].sort(
    (a, b) => isLoose(a) - isLoose(b) || b.updatedAt.localeCompare(a.updatedAt),
  );
}

export function notebookItem({ id, name }: Pick<NotebookSummary, 'id' | 'name'>): LibraryItem {
  return { type: 'folder', id, name, parentId: null };
}
