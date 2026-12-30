import { useMemo } from 'react';
import type { ExplorerRow } from '../../model/library';
import { notebookRows } from '../../model/notebooks';
import { useLibraryStore } from '../../state/libraryStore';
import { usePanelStore } from '../../state/panelStore';
import { usePlaceStore } from '../../state/placeStore';

export function getExplorerRows(): ExplorerRow[] {
  const { notebookId } = usePlaceStore.getState();
  if (notebookId === null) return [];
  const { folders, documents } = useLibraryStore.getState();
  const { expandedFolders } = usePanelStore.getState();
  return notebookRows(notebookId, folders, documents, new Set(expandedFolders));
}

export function useExplorerRows(): ExplorerRow[] {
  const notebookId = usePlaceStore((s) => s.notebookId);
  const folders = useLibraryStore((s) => s.folders);
  const documents = useLibraryStore((s) => s.documents);
  const expandedFolders = usePanelStore((s) => s.expandedFolders);
  return useMemo(
    () =>
      notebookId === null
        ? []
        : notebookRows(notebookId, folders, documents, new Set(expandedFolders)),
    [notebookId, folders, documents, expandedFolders],
  );
}
