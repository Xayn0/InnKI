/** Loads and groups items in "Recently deleted", keeping the sidebar badge in sync. */
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  getRepositories,
  PersistenceError,
  type DeletedDocumentMeta,
  type DeletedItems,
} from '@/services/persistence';
import { setTrashCount } from '../state/trashStore';
import type { DeletedEntry } from './RecentlyDeletedRow';

export type TrashLoadState =
  | { status: 'loading' }
  | { status: 'unavailable'; message: string }
  | { status: 'ready'; items: DeletedItems };

export function useRecentlyDeleted() {
  const [reloadCount, setReloadCount] = useState(0);
  const [state, setState] = useState<TrashLoadState>({ status: 'loading' });

  useEffect(() => {
    let cancelled = false;
    getRepositories()
      .history.listDeleted()
      .then(
        (items) => {
          if (cancelled) return;
          setTrashCount(items);
          setState({ status: 'ready', items });
        },
        (error) => {
          if (!cancelled) {
            setState({ status: 'unavailable', message: trashErrorMessage(error) });
          }
        },
      );
    return () => {
      cancelled = true;
    };
  }, [reloadCount]);

  const reload = useCallback(() => {
    setState({ status: 'loading' });
    setReloadCount((count) => count + 1);
  }, []);

  const entries = useMemo<DeletedEntry[]>(() => {
    if (state.status !== 'ready') return [];
    return groupDeletedItems(state.items);
  }, [state]);

  return { state, entries, reload };
}

export function groupDeletedItems({ folders, documents }: DeletedItems): DeletedEntry[] {
  const rootFolders = folders.filter((folder) => folder.id === folder.rootFolderId);
  const rootIds = new Set(rootFolders.map((folder) => folder.id));
  const docsByRoot = new Map<string, DeletedDocumentMeta[]>();
  const standaloneDocs: DeletedDocumentMeta[] = [];

  for (const doc of documents) {
    if (doc.rootFolderId !== null && rootIds.has(doc.rootFolderId)) {
      const list = docsByRoot.get(doc.rootFolderId) ?? [];
      list.push(doc);
      docsByRoot.set(doc.rootFolderId, list);
    } else {
      standaloneDocs.push(doc);
    }
  }

  const combined: Array<{ deletedAt: string; entry: DeletedEntry }> = [
    ...rootFolders.map((folder) => ({
      deletedAt: folder.deletedAt,
      entry: { kind: 'folder' as const, folder, documents: docsByRoot.get(folder.id) ?? [] },
    })),
    ...standaloneDocs.map((document) => ({
      deletedAt: document.deletedAt,
      entry: { kind: 'document' as const, document },
    })),
  ];
  return combined.sort((a, b) => b.deletedAt.localeCompare(a.deletedAt)).map(({ entry }) => entry);
}

export function trashErrorMessage(error: unknown): string {
  if (error instanceof PersistenceError) {
    if (error.code === 'network') {
      return 'Recently deleted is not available while you are offline.';
    }
    return error.message;
  }
  return 'Recently deleted is not available right now.';
}
