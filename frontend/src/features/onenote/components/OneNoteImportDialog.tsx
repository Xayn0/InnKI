import { useCallback } from 'react';
import { Button, Dialog, DialogContent, DialogFooter } from '@/shared/ui';
import { importOneNoteFiles, type ImportOneNoteFilesOptions } from '../actions/importOneNoteFiles';
import { useImportStore } from '../state/importStore';
import { ExportHelp } from './ExportHelp';
import { FileDropArea } from './FileDropArea';
import { RunningImport } from './RunningImport';

interface OneNoteImportDialogProps {
  folderId: string | null;
  onImported: ImportOneNoteFilesOptions['onImported'];
  onClose: () => void;
}

export function OneNoteImportDialog({ folderId, onImported, onClose }: OneNoteImportDialogProps) {
  const running = useImportStore((s) => s.running);

  const watchImportRef = useCallback(
    (node: HTMLDivElement | null) => {
      if (!node) return;
      return useImportStore.subscribe((now, before) => {
        if (before.running && !now.running) onClose();
      });
    },
    [onClose],
  );

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        title="Import from OneNote"
        description="Handwriting, text, tables, and pictures are imported directly in your browser. Nothing is sent to a server."
        size="md"
      >
        <div ref={watchImportRef}>
          {running ? (
            <RunningImport {...running} />
          ) : (
            <div className="space-y-4">
              <FileDropArea
                onFiles={(files) =>
                  void importOneNoteFiles(files, { parentFolderId: folderId, onImported })
                }
              />
              <ExportHelp />
              <DialogFooter>
                <Button variant="ghost" onClick={onClose}>
                  Close
                </Button>
              </DialogFooter>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
