/** One entry in Recently deleted: a document, or a folder that can be opened to see what was in it. */
import { ChevronDown, ChevronRight, Folder, RotateCcw, Trash2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Button, IconButton } from '@/shared/ui';
import type { DeletedEntry } from '../model/deletedEntries';
import { formatDaysLeft, formatTimeInSentence } from '../model/formatTime';
import { ConfirmInPlace } from './ConfirmInPlace';
import { DeletedFolderContent } from './DeletedFolderContent';
import { DocumentKindIcon } from './DocumentKindIcon';

interface RecentlyDeletedRowProps {
  entry: DeletedEntry;
  folderNames: ReadonlyMap<string, string>;
  busyId: string | null;
  onRestore: (entry: DeletedEntry) => void;
  onPurge: (entry: DeletedEntry) => void;
}

export function RecentlyDeletedRow({
  entry,
  folderNames,
  busyId,
  onRestore,
  onPurge,
}: RecentlyDeletedRowProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const isRunning = busyId === entry.id;
  const isDisabled = busyId !== null;

  return (
    <li className="rounded-md border border-border bg-surface">
      <div className="flex flex-wrap items-center gap-2 px-3 py-2.5">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <EntryIcon
            entry={entry}
            isExpanded={isExpanded}
            onToggle={() => setIsExpanded(!isExpanded)}
          />
          <div className="min-w-0 flex-1">
            <p className="truncate font-medium text-fg">{entry.name}</p>
            <p className="text-xs text-fg-muted sm:truncate">
              {describe(entry, folderNames)} · Deleted {formatTimeInSentence(entry.deletedAt)} ·{' '}
              {formatDaysLeft(entry.deletedAt)}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center justify-end gap-1.5 max-sm:w-full">
          <ConfirmInPlace
            confirmLabel="Delete permanently"
            isRunning={isRunning}
            isDisabled={isDisabled}
            onConfirm={() => onPurge(entry)}
          >
            {(ask) => (
              <>
                <Button
                  size="sm"
                  loading={isRunning}
                  disabled={isDisabled}
                  onClick={() => onRestore(entry)}
                >
                  <RotateCcw aria-hidden />
                  Restore
                </Button>
                <IconButton
                  label={`Delete ${entry.name} permanently`}
                  size="sm"
                  disabled={isDisabled}
                  onClick={ask}
                  className="hover:text-danger"
                >
                  <Trash2 />
                </IconButton>
              </>
            )}
          </ConfirmInPlace>
        </div>
      </div>
      {entry.type === 'folder' && isExpanded && (
        <DeletedFolderContent
          documents={entry.documents}
          isDisabled={isDisabled}
          onRestore={onRestore}
        />
      )}
    </li>
  );
}

interface EntryIconProps {
  entry: DeletedEntry;
  isExpanded: boolean;
  onToggle: () => void;
}

/** The icon of a folder with documents is a button that shows them. */
function EntryIcon({ entry, isExpanded, onToggle }: EntryIconProps): ReactNode {
  if (entry.type === 'document') return <DocumentKindIcon kind={entry.document.kind} />;
  const folder = <Folder aria-hidden className="size-4 shrink-0 text-fg-muted" />;
  if (entry.documents.length === 0) return folder;
  return (
    <>
      <IconButton
        label={`${isExpanded ? 'Hide' : 'Show'} documents in ${entry.name}`}
        size="sm"
        onClick={onToggle}
      >
        {isExpanded ? <ChevronDown /> : <ChevronRight />}
      </IconButton>
      {folder}
    </>
  );
}

/** What is in a folder, or where a document goes when it is restored. */
function describe(entry: DeletedEntry, folderNames: ReadonlyMap<string, string>): string {
  if (entry.type === 'folder') {
    const count = entry.documents.length;
    if (count === 0) return 'Empty folder';
    return count === 1 ? '1 document' : `${count} documents`;
  }
  const { folderId } = entry.document;
  if (folderId === null) return 'Top level';
  const folderName = folderNames.get(folderId);
  return folderName ? `From ${folderName}` : 'Restores to top level';
}
