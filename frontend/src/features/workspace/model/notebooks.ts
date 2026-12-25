/**
 * Notebooks: what somebody opens to work in, like a project in a code editor. A notebook is a folder at
 * the top level, so nothing had to be moved when they were introduced and older versions of the app can
 * still show everything. Documents that lie at the top level themselves are the "loose notes".
 */
import type { DocumentMeta, FolderRecord } from '@/services/persistence';
import { explorerRows, type ExplorerRow, type LibraryItem } from './library';

/** Stands for the notebook of the loose notes, which has no folder. */
export const LOOSE_NOTES = 'loose';
export const LOOSE_NOTES_NAME = 'Loose notes';

export interface NotebookSummary {
  /** The id of its folder, or LOOSE_NOTES. */
  id: string;
  name: string;
  documentCount: number;
  /** The latest change to it or to anything in it. */
  updatedAt: string;
}

/** The folder that holds what is on the first level of a notebook. Null for the loose notes. */
export function rootFolderOf(notebookId: string): string | null {
  return notebookId === LOOSE_NOTES ? null : notebookId;
}

/** The notebook that a folder is in, or is itself. */
export function notebookOf(folders: readonly FolderRecord[], folderId: string | null): string {
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  let notebookId = LOOSE_NOTES;
  // For a moment, folders can lie in a circle, see model/moving.ts.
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

/** What the explorer shows of a notebook. */
export function notebookRows(
  notebookId: string,
  folders: FolderRecord[],
  documents: DocumentMeta[],
  expandedFolders: ReadonlySet<string>,
): ExplorerRow[] {
  // Next to the loose notes there are only the other notebooks, which are none of their business.
  const shown = notebookId === LOOSE_NOTES ? [] : folders;
  return explorerRows(shown, documents, expandedFolders, rootFolderOf(notebookId));
}

/** Latest changes first. The loose notes come last, and only if there are any. */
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

/** For the actions that work on items of the explorer. */
export function notebookItem({ id, name }: Pick<NotebookSummary, 'id' | 'name'>): LibraryItem {
  return { type: 'folder', id, name, parentId: null };
}
