import { Button, DialogFooter, Spinner } from '@/shared/ui';
import type { ImportProgress } from '../worker/protocol';

interface RunningImportProps {
  progress: ImportProgress;
  cancel: () => void;
}

/** What the import is doing. With several sections, a bar shows how many are done. */
export function RunningImport({ progress: { message, done, total }, cancel }: RunningImportProps) {
  return (
    <div className="space-y-3 py-2" role="status" aria-live="polite">
      <div className="flex items-center gap-2.5 text-fg">
        <Spinner />
        <span className="truncate">{message}</span>
      </div>
      {total > 1 && (
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-active">
          <div
            className="h-full bg-accent transition-[width] duration-150"
            style={{ width: `${(done / total) * 100}%` }}
          />
        </div>
      )}
      <DialogFooter>
        <Button variant="secondary" onClick={cancel}>
          Cancel import
        </Button>
      </DialogFooter>
    </div>
  );
}
