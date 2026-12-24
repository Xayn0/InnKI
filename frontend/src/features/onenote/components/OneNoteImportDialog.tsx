/**
 * Modal dialog for "Import from OneNote": briefly explains how to export from OneNote on Windows
 * or the web (and when to use PDF instead), lets users pick or drop files, and shows live progress
 * with a Cancel button for large imports.
 */
import { FileUp } from 'lucide-react';
import { useState, type DragEvent } from 'react';
import { cn } from '@/shared/lib/cn';
import { pickFiles } from '@/shared/lib/pickFiles';
import { Button, Dialog, DialogContent, DialogFooter, Spinner } from '@/shared/ui';
import { importOneNoteFiles } from '../actions/runOneNoteImport';
import { ONENOTE_ACCEPT } from '../model/limits';
import type { ImportSummary } from '../model/types';
import { useOneNoteImportStore } from '../state/importStore';

export interface OneNoteImportDialogProps {
  folderId: string | null;
  onImported: (summary: ImportSummary) => Promise<void> | void;
  onClose: () => void;
}

export function OneNoteImportDialog({ folderId, onImported, onClose }: OneNoteImportDialogProps) {
  const status = useOneNoteImportStore((s) => s.status);
  const progress = useOneNoteImportStore((s) => s.progress);
  const cancel = useOneNoteImportStore((s) => s.cancel);
  const [isDragOver, setIsDragOver] = useState(false);

  const isRunning = status === 'running';

  const startImport = (files: File[]) => {
    if (files.length === 0) return;
    void importOneNoteFiles(files, { parentFolderId: folderId, onImported }).then(() => {
      onClose();
    });
  };

  const handleChooseFiles = () => {
    pickFiles({ accept: ONENOTE_ACCEPT, multiple: true }, startImport);
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = 'copy';
    setIsDragOver(true);
  };

  const handleDragLeave = () => setIsDragOver(false);

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragOver(false);
    if (isRunning) return;
    startImport([...event.dataTransfer.files]);
  };

  const percent =
    progress && progress.total > 1
      ? Math.min(100, Math.round((progress.done / progress.total) * 100))
      : null;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        title="Import from OneNote"
        description="Handwriting, text, tables, and pictures are imported directly in your browser. Nothing is sent to a server."
        size="md"
      >
        {isRunning ? (
          <div className="space-y-3 py-2" role="status" aria-live="polite">
            <div className="flex items-center gap-2.5 text-fg">
              <Spinner />
              <span className="truncate">{progress?.message ?? 'Importing…'}</span>
            </div>
            {percent !== null && (
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-active">
                <div
                  className="h-full bg-accent transition-[width] duration-150"
                  style={{ width: `${percent}%` }}
                />
              </div>
            )}
            <DialogFooter>
              <Button variant="secondary" onClick={cancel}>
                Cancel import
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <div className="space-y-4">
            <div
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              className={cn(
                'flex flex-col items-center gap-3 rounded-lg border border-dashed border-border-strong bg-surface p-5 text-center transition-colors',
                isDragOver && 'border-accent bg-accent-soft',
              )}
            >
              <FileUp aria-hidden className="size-6 text-fg-muted" />
              <div className="space-y-0.5">
                <p className="font-medium text-fg">Drop a .one, .onepkg, or .zip file here</p>
                <p className="text-xs text-fg-muted">Or choose files from this device</p>
              </div>
              <Button variant="primary" onClick={handleChooseFiles}>
                Choose OneNote file…
              </Button>
            </div>

            <div className="space-y-2 rounded-md bg-surface-sidebar p-3 text-xs leading-relaxed text-fg-muted">
              <p className="font-medium text-fg">How to get your file from OneNote</p>
              <ul className="list-disc space-y-1 pl-4">
                <li>
                  <span className="font-medium text-fg">OneNote on Windows:</span> File → Export →
                  Notebook (<code className="font-mono">.onepkg</code>) or Section (
                  <code className="font-mono">.one</code>).
                </li>
                <li>
                  <span className="font-medium text-fg">OneNote on the web:</span> right-click a
                  notebook → Export notebook (<code className="font-mono">.zip</code>, personal
                  accounts only).
                </li>
                <li>
                  <span className="font-medium text-fg">Other devices or school web accounts:</span>{' '}
                  export a PDF in OneNote and use Upload PDF instead.
                </li>
              </ul>
            </div>

            <DialogFooter>
              <Button variant="ghost" onClick={onClose}>
                Close
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
