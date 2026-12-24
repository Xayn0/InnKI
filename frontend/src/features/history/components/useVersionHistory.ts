/** Loads the version list and selected version payload for one document, caching loaded scenes. */
import { useCallback, useEffect, useState } from 'react';
import {
  getRepositories,
  PersistenceError,
  type DocumentVersion,
  type DocumentVersionMeta,
} from '@/services/persistence';

export type VersionListState =
  | { status: 'loading' }
  | { status: 'unavailable'; message: string }
  | { status: 'ready'; versions: DocumentVersionMeta[] };

export type LoadedVersionState =
  | { id: string; status: 'ready'; version: DocumentVersion }
  | { id: string; status: 'failed'; message: string };

export function useVersionHistory(documentId: string, prepareHistory?: () => Promise<void>) {
  const [reloadCount, setReloadCount] = useState(0);
  const [listState, setListState] = useState<VersionListState>({ status: 'loading' });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [cache, setCache] = useState<Record<string, DocumentVersion>>({});
  const [loadError, setLoadError] = useState<{ id: string; message: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      try {
        await prepareHistory?.();
        const versions = await getRepositories().history.listVersions(documentId);
        if (cancelled) return;
        setListState({ status: 'ready', versions });
        setSelectedId((previous) =>
          previous && versions.some((version) => version.id === previous)
            ? previous
            : (versions[0]?.id ?? null),
        );
      } catch (error) {
        if (!cancelled) {
          setListState({ status: 'unavailable', message: historyErrorMessage(error) });
        }
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [documentId, prepareHistory, reloadCount]);

  const cached = selectedId ? cache[selectedId] : undefined;

  useEffect(() => {
    if (!selectedId || cached) return;
    let cancelled = false;
    getRepositories()
      .history.loadVersion(selectedId)
      .then(
        (version) => {
          if (cancelled) return;
          setCache((previous) => ({ ...previous, [selectedId]: version }));
          setLoadError((previous) => (previous?.id === selectedId ? null : previous));
        },
        (error) => {
          if (!cancelled) {
            setLoadError({ id: selectedId, message: historyErrorMessage(error) });
          }
        },
      );
    return () => {
      cancelled = true;
    };
  }, [selectedId, cached]);

  const reload = useCallback(() => {
    setListState({ status: 'loading' });
    setReloadCount((count) => count + 1);
  }, []);

  const removeFromList = useCallback((versionId: string) => {
    setCache((previous) => {
      const { [versionId]: _removed, ...rest } = previous;
      return rest;
    });
    setListState((current) => {
      if (current.status !== 'ready') return current;
      const next = current.versions.filter((version) => version.id !== versionId);
      setSelectedId(next[0]?.id ?? null);
      return { status: 'ready', versions: next };
    });
  }, []);

  const activeVersion: LoadedVersionState | null = cached
    ? { id: cached.id, status: 'ready', version: cached }
    : loadError && loadError.id === selectedId
      ? { id: loadError.id, status: 'failed', message: loadError.message }
      : null;

  return { listState, selectedId, setSelectedId, activeVersion, reload, removeFromList };
}

export function historyErrorMessage(error: unknown): string {
  if (error instanceof PersistenceError) {
    if (error.code === 'network') return 'Version history is not available while you are offline.';
    return error.message;
  }
  return 'Version history is not available right now.';
}
