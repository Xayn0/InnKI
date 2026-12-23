/** The scrollable list of folders, drafts and PDFs, which also takes PDFs from the desktop. */
import { useMemo, useRef } from 'react';
import { Button, EmptyState } from '@/shared/ui';
import { createDraft, uploadPdfs } from '../../actions/libraryActions';
import { pickPdfFiles } from '../../lib/pickPdfFiles';
import { explorerRows } from '../../model/library';
import { useLibraryStore } from '../../state/libraryStore';
import { usePanelStore } from '../../state/panelStore';
import { DropZone } from './DropZone';
import { rowAt } from './explorerSurface';
import { ExplorerTree } from './ExplorerTree';
import { ItemDragPreview } from './ItemDragPreview';
import { useFileDrop } from './useFileDrop';

export function Explorer() {
  const isLoaded = useLibraryStore((s) => s.status === 'ready');
  const folders = useLibraryStore((s) => s.folders);
  const documents = useLibraryStore((s) => s.documents);
  const expandedFolders = usePanelStore((s) => s.expandedFolders);
  const rows = useMemo(
    () => explorerRows(folders, documents, new Set(expandedFolders)),
    [folders, documents, expandedFolders],
  );

  const scrollerRef = useRef<HTMLDivElement>(null);
  const treeRef = useRef<HTMLDivElement>(null);
  const fileDrop = useFileDrop((y) =>
    treeRef.current ? rowAt({ tree: treeRef.current, getRows: () => rows }, y) : null,
  );

  return (
    <div
      ref={scrollerRef}
      {...(isLoaded && fileDrop)}
      className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
    >
      {isLoaded &&
        (rows.length > 0 ? (
          <ExplorerTree ref={treeRef} scrollerRef={scrollerRef} rows={rows} />
        ) : (
          <EmptyExplorer />
        ))}
      <ItemDragPreview />
    </div>
  );
}

function EmptyExplorer() {
  return (
    <div className="relative min-h-full">
      <DropZone rows={[]} />
      <EmptyState
        title="No documents yet"
        description="Start a draft to scribble on, or add a PDF to work through."
      >
        <Button variant="primary" onClick={() => void createDraft()}>
          New draft
        </Button>
        <Button onClick={() => pickPdfFiles((files) => void uploadPdfs(files))}>Upload PDF</Button>
      </EmptyState>
    </div>
  );
}
