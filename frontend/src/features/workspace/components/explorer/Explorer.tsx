/** The folder tree with drafts and PDFs. */
import { useCallback, useMemo, useState, type FocusEvent } from 'react';
import { Button, EmptyState } from '@/shared/ui';
import { createDraft, openInEditor, uploadPdfs } from '../../actions/libraryActions';
import { pickPdfFiles } from '../../lib/pickPdfFiles';
import { explorerRows, type ExplorerRow } from '../../model/library';
import { selectFocusedDocumentId, useEditorStore } from '../../state/editorStore';
import { useLibraryStore } from '../../state/libraryStore';
import { usePanelStore } from '../../state/panelStore';
import { ExplorerItem } from './ExplorerItem';
import { useTreeKeyboard } from './useTreeKeyboard';

export function Explorer() {
  const isLoaded = useLibraryStore((s) => s.status === 'ready');
  const folders = useLibraryStore((s) => s.folders);
  const documents = useLibraryStore((s) => s.documents);
  const expandedFolders = usePanelStore((s) => s.expandedFolders);
  const setFolderExpanded = usePanelStore((s) => s.setFolderExpanded);
  const currentId = useEditorStore(selectFocusedDocumentId);
  const [lastFocusedId, setLastFocusedId] = useState<string | null>(null);

  const rows = useMemo(
    () => explorerRows(folders, documents, new Set(expandedFolders)),
    [folders, documents, expandedFolders],
  );

  const activate = useCallback(
    ({ item, expanded }: ExplorerRow) => {
      if (item.type === 'folder') setFolderExpanded(item.id, !expanded);
      else openInEditor(item.id);
    },
    [setFolderExpanded],
  );
  const handleKeyDown = useTreeKeyboard({
    rows,
    onActivate: activate,
    onExpand: setFolderExpanded,
  });

  if (!isLoaded) return null;
  if (rows.length === 0) return <EmptyExplorer />;

  const isVisible = (id: string | null) => rows.some(({ item }) => item.id === id);
  const tabStopId = [lastFocusedId, currentId].find(isVisible) ?? rows[0]?.item.id;

  return (
    <div
      role="tree"
      aria-label="Documents"
      onKeyDown={handleKeyDown}
      onFocus={(event: FocusEvent<HTMLElement>) =>
        setLastFocusedId(
          event.target.closest<HTMLElement>('[data-item-id]')?.dataset.itemId ?? null,
        )
      }
      className="px-2 pb-4"
    >
      {rows.map((row) => (
        <ExplorerItem
          key={row.item.id}
          row={row}
          isCurrent={row.item.id === currentId}
          isTabStop={row.item.id === tabStopId}
          hasFolders={folders.length > 0}
          onActivate={activate}
        />
      ))}
    </div>
  );
}

function EmptyExplorer() {
  return (
    <EmptyState
      title="No documents yet"
      description="Start a draft to scribble on, or add a PDF to work through."
    >
      <Button variant="primary" onClick={() => void createDraft()}>
        New draft
      </Button>
      <Button onClick={() => pickPdfFiles((files) => void uploadPdfs(files))}>Upload PDF</Button>
    </EmptyState>
  );
}
