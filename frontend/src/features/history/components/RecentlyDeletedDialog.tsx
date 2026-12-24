/**
 * Modal dialog listing documents and folders deleted in the last 30 days, allowing users to
 * restore them to their folder (or top level if gone) or delete them permanently.
 */
import { useState } from 'react';
import {
  getRepositories,
  type DeletedDocumentMeta,
  type DeletedFolderRecord,
} from '@/services/persistence';
import { Button, Dialog, DialogContent, EmptyState, Spinner, toast } from '@/shared/ui';
import { RecentlyDeletedRow } from './RecentlyDeletedRow';
import { trashErrorMessage, useRecentlyDeleted } from './useRecentlyDeleted';

export interface RecentlyDeletedDialogProps {
  existingFolderNames: ReadonlyMap<string, string>;
  onRestored: (restored: { documentId?: string }) => Promise<void>;
  onClose: () => void;
}

const TRASH_TOAST_ID = 'recently-deleted-action';

export function RecentlyDeletedDialog({
  existingFolderNames,
  onRestored,
  onClose,
}: RecentlyDeletedDialogProps) {
  const { state, entries, reload } = useRecentlyDeleted();
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [confirmingEmpty, setConfirmingEmpty] = useState(false);

  const runAction = async (key: string, action: () => Promise<void>, failureTitle: string) => {
    setBusyKey(key);
    try {
      await action();
    } catch (error) {
      toast.error(failureTitle, { id: TRASH_TOAST_ID, description: trashErrorMessage(error) });
    } finally {
      setBusyKey(null);
    }
  };

  const handleRestoreDocument = (doc: DeletedDocumentMeta) =>
    void runAction(
      `doc:${doc.id}`,
      async () => {
        const restored = await getRepositories().history.restoreDocument(doc.id);
        await onRestored({ documentId: restored.id });
        const folderName =
          restored.folderId !== null ? existingFolderNames.get(restored.folderId) : undefined;
        toast.success(`Restored “${restored.title}”`, {
          id: TRASH_TOAST_ID,
          description: folderName ? `Back in ${folderName}.` : 'Restored to the top level.',
        });
        reload();
      },
      `Could not restore “${doc.title}”`,
    );

  const handleRestoreFolder = (folder: DeletedFolderRecord) =>
    void runAction(
      `folder:${folder.id}`,
      async () => {
        await getRepositories().history.restoreFolder(folder.id);
        await onRestored({});
        toast.success(`Restored “${folder.name}”`, { id: TRASH_TOAST_ID });
        reload();
      },
      `Could not restore “${folder.name}”`,
    );

  const handlePurgeDocument = (doc: DeletedDocumentMeta) =>
    void runAction(
      `doc:${doc.id}`,
      async () => {
        await getRepositories().history.purgeDeletedDocument(doc.id);
        toast.info(`Permanently deleted “${doc.title}”`, { id: TRASH_TOAST_ID });
        reload();
      },
      `Could not delete “${doc.title}”`,
    );

  const handlePurgeFolder = (folder: DeletedFolderRecord) =>
    void runAction(
      `folder:${folder.id}`,
      async () => {
        await getRepositories().history.purgeDeletedFolder(folder.id);
        toast.info(`Permanently deleted “${folder.name}”`, { id: TRASH_TOAST_ID });
        reload();
      },
      `Could not delete “${folder.name}”`,
    );

  const handleEmpty = () =>
    void runAction(
      'empty',
      async () => {
        await getRepositories().history.emptyDeleted();
        setConfirmingEmpty(false);
        toast.info('Emptied Recently deleted', { id: TRASH_TOAST_ID });
        reload();
      },
      'Could not empty Recently deleted',
    );

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent
        title="Recently deleted"
        description="Deleted documents and folders stay here for 30 days before they are removed permanently."
        size="lg"
        className="top-[8dvh] flex h-[min(34rem,84dvh)] max-h-none flex-col overflow-hidden p-0 max-sm:top-[4dvh] max-sm:h-[92dvh] [&>div]:mt-3 [&>div]:min-h-0 [&>div]:flex-1 [&>h2]:px-5 [&>h2]:pt-4 [&>p]:px-5"
      >
        <div className="flex h-full flex-col border-t border-border">
          {state.status === 'loading' ? (
            <div className="flex flex-1 items-center justify-center">
              <Spinner label="Loading recently deleted items" />
            </div>
          ) : state.status === 'unavailable' ? (
            <EmptyState
              className="flex-1 justify-center"
              title="Recently deleted is not available"
              description={state.message}
            >
              <Button onClick={reload}>Try again</Button>
            </EmptyState>
          ) : entries.length === 0 ? (
            <EmptyState
              className="flex-1 justify-center"
              title="Nothing in Recently deleted"
              description="Documents and folders you delete appear here for 30 days."
            />
          ) : (
            <>
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-2.5">
                <span className="text-xs text-fg-muted">
                  {entries.length === 1 ? '1 item' : `${entries.length} items`}
                </span>
                <div className="flex items-center gap-1.5">
                  {confirmingEmpty ? (
                    <>
                      <Button
                        variant="danger"
                        size="sm"
                        loading={busyKey === 'empty'}
                        disabled={busyKey !== null}
                        onClick={handleEmpty}
                      >
                        Delete all permanently
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={busyKey !== null}
                        onClick={() => setConfirmingEmpty(false)}
                      >
                        Cancel
                      </Button>
                    </>
                  ) : (
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={busyKey !== null}
                      onClick={() => setConfirmingEmpty(true)}
                      className="text-fg-muted hover:text-danger"
                    >
                      Empty
                    </Button>
                  )}
                </div>
              </div>
              <ul
                aria-label="Recently deleted items"
                className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto overscroll-contain px-5 py-3"
              >
                {entries.map((entry) => (
                  <RecentlyDeletedRow
                    key={
                      entry.kind === 'folder' ? `f-${entry.folder.id}` : `d-${entry.document.id}`
                    }
                    entry={entry}
                    existingFolderNames={existingFolderNames}
                    busyKey={busyKey}
                    onRestoreDocument={handleRestoreDocument}
                    onRestoreFolder={handleRestoreFolder}
                    onPurgeDocument={handlePurgeDocument}
                    onPurgeFolder={handlePurgeFolder}
                  />
                ))}
              </ul>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
