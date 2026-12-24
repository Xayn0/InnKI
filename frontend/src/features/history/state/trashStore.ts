/**
 * Tracks how many top-level items wait in "Recently deleted" so the sidebar entry can show a quiet
 * count badge without querying IndexedDB or Supabase on every render. Cleared on account switch.
 */
import { create } from 'zustand';
import { getRepositories, type DeletedItems } from '@/services/persistence';

interface TrashState {
  /** Number of top-level deleted entries (deleted root folders + standalone deleted documents). */
  count: number;
}

export const useTrashStore = create<TrashState>(() => ({ count: 0 }));

export function countTopLevelDeleted({ folders, documents }: DeletedItems): number {
  const rootFolders = folders.filter((folder) => folder.id === folder.rootFolderId).length;
  const standaloneDocs = documents.filter((doc) => doc.rootFolderId === null).length;
  return rootFolders + standaloneDocs;
}

export function clearTrashCount(): void {
  useTrashStore.setState({ count: 0 });
}

export function setTrashCount(items: DeletedItems): void {
  useTrashStore.setState({ count: countTopLevelDeleted(items) });
}

/** Refreshes the badge from the active repository. Ignores errors so the sidebar stays quiet. */
export async function refreshTrashCount(): Promise<void> {
  const repositories = getRepositories();
  try {
    const items = await repositories.history.listDeleted();
    if (getRepositories().history === repositories.history) {
      setTrashCount(items);
    }
  } catch {
    if (getRepositories().history === repositories.history) {
      clearTrashCount();
    }
  }
}
