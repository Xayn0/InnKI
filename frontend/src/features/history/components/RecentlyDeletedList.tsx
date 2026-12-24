import { Button, EmptyState } from '@/shared/ui';
import type { DeletedEntry } from '../model/deletedEntries';
import { ConfirmInPlace } from './ConfirmInPlace';
import { RecentlyDeletedRow } from './RecentlyDeletedRow';
import { EVERYTHING, useTrashActions } from './useTrashActions';

interface RecentlyDeletedListProps {
  entries: DeletedEntry[];
  folderNames: ReadonlyMap<string, string>;
  onRestored: (documentId?: string) => Promise<void>;
}

export function RecentlyDeletedList({
  entries,
  folderNames,
  onRestored,
}: RecentlyDeletedListProps) {
  const { busyId, restore, purge, empty } = useTrashActions(folderNames, onRestored);

  if (entries.length === 0) {
    return (
      <EmptyState
        className="flex-1 justify-center"
        title="Nothing in Recently deleted"
        description="Documents and folders you delete appear here for 30 days."
      />
    );
  }
  return (
    <>
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-2.5">
        <span className="text-xs text-fg-muted">
          {entries.length === 1 ? '1 item' : `${entries.length} items`}
        </span>
        <div className="flex items-center gap-1.5">
          <ConfirmInPlace
            confirmLabel="Delete all permanently"
            isRunning={busyId === EVERYTHING}
            isDisabled={busyId !== null}
            onConfirm={empty}
          >
            {(ask) => (
              <Button
                variant="ghost"
                size="sm"
                disabled={busyId !== null}
                onClick={ask}
                className="text-fg-muted hover:text-danger"
              >
                Empty
              </Button>
            )}
          </ConfirmInPlace>
        </div>
      </div>
      <ul
        aria-label="Recently deleted items"
        className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto overscroll-contain px-5 py-3"
      >
        {entries.map((entry) => (
          <RecentlyDeletedRow
            key={entry.id}
            entry={entry}
            folderNames={folderNames}
            busyId={busyId}
            onRestore={restore}
            onPurge={purge}
          />
        ))}
      </ul>
    </>
  );
}
