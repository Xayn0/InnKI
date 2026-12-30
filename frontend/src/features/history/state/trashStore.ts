import { useSyncExternalStore } from 'react';
import { create } from 'zustand';
import { getRepositories } from '@/services/persistence';
import { toEntries, type DeletedEntry } from '../model/deletedEntries';
import { load, LOADING, type LoadState } from '../model/loadState';

interface TrashState {
  trash: LoadState<DeletedEntry[]>;
}

export const useTrashStore = create<TrashState>(() => ({ trash: LOADING }));

let latestRequest = 0;

export async function refreshTrash(): Promise<void> {
  if (useTrashStore.getState().trash.status === 'failed') clearTrash();
  latestRequest += 1;
  const request = latestRequest;
  const trash = await load(async () => toEntries(await getRepositories().history.listDeleted()));
  if (request === latestRequest) useTrashStore.setState({ trash });
}

export function clearTrash(): void {
  latestRequest += 1;
  useTrashStore.setState({ trash: LOADING });
}

function subscribeTrash(onChange: () => void): () => void {
  const unsubscribe = useTrashStore.subscribe(onChange);
  void refreshTrash();
  return unsubscribe;
}

const selectTrash = () => useTrashStore.getState().trash;

export function useFreshTrash(): LoadState<DeletedEntry[]> {
  return useSyncExternalStore(subscribeTrash, selectTrash, selectTrash);
}
