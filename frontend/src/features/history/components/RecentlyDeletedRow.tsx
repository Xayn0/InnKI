/** One row in Recently deleted: either a standalone document or a deleted folder with its contents. */
import {
  ChevronDown,
  ChevronRight,
  FileText,
  Folder,
  RotateCcw,
  StickyNote,
  Trash2,
} from 'lucide-react';
import { useState } from 'react';
import type { DeletedDocumentMeta, DeletedFolderRecord } from '@/services/persistence';
import { Button, IconButton } from '@/shared/ui';
import { formatDaysLeft, formatPlainTime } from '../model/formatTime';

export type DeletedEntry =
  | { kind: 'document'; document: DeletedDocumentMeta }
  | { kind: 'folder'; folder: DeletedFolderRecord; documents: DeletedDocumentMeta[] };

interface RecentlyDeletedRowProps {
  entry: DeletedEntry;
  existingFolderNames: ReadonlyMap<string, string>;
  busyKey: string | null;
  onRestoreDocument: (doc: DeletedDocumentMeta) => void;
  onRestoreFolder: (folder: DeletedFolderRecord) => void;
  onPurgeDocument: (doc: DeletedDocumentMeta) => void;
  onPurgeFolder: (folder: DeletedFolderRecord) => void;
}

export function RecentlyDeletedRow({
  entry,
  existingFolderNames,
  busyKey,
  onRestoreDocument,
  onRestoreFolder,
  onPurgeDocument,
  onPurgeFolder,
}: RecentlyDeletedRowProps) {
  const [confirming, setConfirming] = useState(false);
  const [expanded, setExpanded] = useState(false);

  if (entry.kind === 'document') {
    const { document } = entry;
    const key = `doc:${document.id}`;
    const isBusy = busyKey !== null;
    const destination = restoreDestination(document.folderId, existingFolderNames);

    return (
      <li className="flex flex-wrap items-center gap-x-2 gap-y-2 rounded-md border border-border bg-surface px-3 py-2.5">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <span aria-hidden className="shrink-0 text-fg-muted">
            {document.kind === 'pdf' ? (
              <FileText className="size-4" />
            ) : (
              <StickyNote className="size-4" />
            )}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate font-medium text-fg">{document.title}</p>
            <p className="text-xs text-fg-muted sm:truncate">
              {destination} · Deleted {formatPlainTime(document.deletedAt).toLowerCase()} ·{' '}
              {formatDaysLeft(document.deletedAt)}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center justify-end gap-1.5 max-sm:w-full">
          {confirming ? (
            <>
              <Button
                variant="danger"
                size="sm"
                loading={busyKey === key}
                disabled={isBusy}
                onClick={() => onPurgeDocument(document)}
              >
                Delete permanently
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={isBusy}
                onClick={() => setConfirming(false)}
              >
                Cancel
              </Button>
            </>
          ) : (
            <>
              <Button
                size="sm"
                loading={busyKey === key}
                disabled={isBusy}
                onClick={() => onRestoreDocument(document)}
              >
                <RotateCcw aria-hidden />
                Restore
              </Button>
              <IconButton
                label={`Delete ${document.title} permanently`}
                size="sm"
                disabled={isBusy}
                onClick={() => setConfirming(true)}
                className="hover:text-danger"
              >
                <Trash2 />
              </IconButton>
            </>
          )}
        </div>
      </li>
    );
  }

  const { folder, documents } = entry;
  const key = `folder:${folder.id}`;
  const isBusy = busyKey !== null;
  const docCount =
    documents.length === 0
      ? 'Empty folder'
      : documents.length === 1
        ? '1 document'
        : `${documents.length} documents`;

  return (
    <li className="rounded-md border border-border bg-surface">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-2 px-3 py-2.5">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          {documents.length > 0 ? (
            <IconButton
              label={
                expanded ? `Hide documents in ${folder.name}` : `Show documents in ${folder.name}`
              }
              size="sm"
              onClick={() => setExpanded((open) => !open)}
            >
              {expanded ? <ChevronDown /> : <ChevronRight />}
            </IconButton>
          ) : (
            <span
              aria-hidden
              className="flex size-7 shrink-0 items-center justify-center text-fg-muted"
            >
              <Folder className="size-4" />
            </span>
          )}
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1.5 truncate font-medium text-fg">
              {documents.length > 0 && (
                <Folder aria-hidden className="size-4 shrink-0 text-fg-muted" />
              )}
              <span className="truncate">{folder.name}</span>
            </p>
            <p className="text-xs text-fg-muted sm:truncate">
              {docCount} · Deleted {formatPlainTime(folder.deletedAt).toLowerCase()} ·{' '}
              {formatDaysLeft(folder.deletedAt)}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center justify-end gap-1.5 max-sm:w-full">
          {confirming ? (
            <>
              <Button
                variant="danger"
                size="sm"
                loading={busyKey === key}
                disabled={isBusy}
                onClick={() => onPurgeFolder(folder)}
              >
                Delete permanently
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={isBusy}
                onClick={() => setConfirming(false)}
              >
                Cancel
              </Button>
            </>
          ) : (
            <>
              <Button
                size="sm"
                loading={busyKey === key}
                disabled={isBusy}
                onClick={() => onRestoreFolder(folder)}
              >
                <RotateCcw aria-hidden />
                Restore
              </Button>
              <IconButton
                label={`Delete ${folder.name} permanently`}
                size="sm"
                disabled={isBusy}
                onClick={() => setConfirming(true)}
                className="hover:text-danger"
              >
                <Trash2 />
              </IconButton>
            </>
          )}
        </div>
      </div>
      {expanded && documents.length > 0 && (
        <ul className="border-t border-border px-3 py-1.5 pl-10">
          {documents.map((doc) => (
            <li
              key={doc.id}
              className="flex items-center justify-between gap-2 py-1 text-xs text-fg-muted"
            >
              <span className="flex min-w-0 items-center gap-1.5 truncate text-fg">
                {doc.kind === 'pdf' ? (
                  <FileText aria-hidden className="size-3.5 shrink-0 text-fg-muted" />
                ) : (
                  <StickyNote aria-hidden className="size-3.5 shrink-0 text-fg-muted" />
                )}
                <span className="truncate">{doc.title}</span>
              </span>
              <Button
                variant="ghost"
                size="sm"
                disabled={isBusy}
                onClick={() => onRestoreDocument(doc)}
              >
                Restore to top level
              </Button>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

function restoreDestination(
  folderId: string | null,
  existingFolderNames: ReadonlyMap<string, string>,
): string {
  if (folderId === null) return 'Top level';
  const name = existingFolderNames.get(folderId);
  return name ? `From ${name}` : 'Restores to top level';
}
