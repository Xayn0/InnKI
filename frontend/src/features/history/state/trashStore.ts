/** What is in Recently deleted, for the list and for the number in the sidebar. */
import { create } from 'zustand';
import { getRepositories } from '@/services/persistence';
import { toEntries, type DeletedEntry } from '../model/deletedEntries';
import { load, LOADING, type LoadState } from '../model/loadState';

interface TrashState {
  trash: LoadState<DeletedEntry[]>;
}

export const useTrashStore = create<TrashState>(() => ({ trash: LOADING }));

/** Only the answer to the latest request counts, because another user may have asked it. */
let latestRequest = 0;

/** Never rejects. A list that is there stays until the new one is. */
export async function refreshTrash(): Promise<void> {
  if (useTrashStore.getState().trash.status === 'failed') clearTrash();
  latestRequest += 1;
  const request = latestRequest;
  const trash = await load(async () => toEntries(await getRepositories().history.listDeleted()));
  if (request === latestRequest) useTrashStore.setState({ trash });
}

/** Call it when another user takes over. */
export function clearTrash(): void {
  latestRequest += 1;
  useTrashStore.setState({ trash: LOADING });
}
