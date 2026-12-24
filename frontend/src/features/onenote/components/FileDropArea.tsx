import { FileUp } from 'lucide-react';
import { useState, type DragEvent } from 'react';
import { cn } from '@/shared/lib/cn';
import { pickFiles } from '@/shared/lib/pickFiles';
import { Button } from '@/shared/ui';
import { ONENOTE_ACCEPT } from '../model/sourceKind';

/** Takes files that are dropped here or chosen with the button. */
export function FileDropArea({ onFiles }: { onFiles: (files: File[]) => void }) {
  const [isDragOver, setIsDragOver] = useState(false);

  // The app around the dialog takes dropped files as well, so these events end here.
  const handleDragOver = (event: DragEvent) => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = 'copy';
    setIsDragOver(true);
  };
  const handleDrop = (event: DragEvent) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragOver(false);
    const files = [...event.dataTransfer.files];
    if (files.length > 0) onFiles(files);
  };

  return (
    <div
      onDragOver={handleDragOver}
      onDragLeave={() => setIsDragOver(false)}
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
      <Button
        variant="primary"
        onClick={() => pickFiles({ accept: ONENOTE_ACCEPT, multiple: true }, onFiles)}
      >
        Choose OneNote file…
      </Button>
    </div>
  );
}
