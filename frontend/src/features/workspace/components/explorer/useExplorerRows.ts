import { useMemo } from 'react';
import { explorerRows, type ExplorerRow } from '../../model/library';
import { useLibraryStore } from '../../state/libraryStore';
import { usePanelStore } from '../../state/panelStore';

/** The visible rows of the explorer. Outside of React, use `visibleRows`. */
export function useExplorerRows(): ExplorerRow[] {
  const folders = useLibraryStore((s) => s.folders);
  const documents = useLibraryStore((s) => s.documents);
  const expandedFolders = usePanelStore((s) => s.expandedFolders);
  return useMemo(
    () => explorerRows(folders, documents, new Set(expandedFolders)),
    [folders, documents, expandedFolders],
  );
}
