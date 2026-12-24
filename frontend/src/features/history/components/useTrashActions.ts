/** What can be done with the entries in Recently deleted, one at a time. Reports how it went. */
import { useState } from 'react';
import { getRepositories, type DeletedDocument } from '@/services/persistence';
import { toast } from '@/shared/ui';
import type { DeletedEntry } from '../model/deletedEntries';
import { historyErrorMessage } from '../model/loadState';
import { refreshTrash } from '../state/trashStore';

const TOAST_ID = 'recently-deleted-action';
/** Stands for all entries, where otherwise the id of one is. */
export const EVERYTHING = 'everything';

export interface TrashActions {
  /** The entry that something is happening to. Meanwhile, nothing else can be done. */
  busyId: string | null;
  restore: (entry: DeletedEntry) => void;
  purge: (entry: DeletedEntry) => void;
  empty: () => void;
}

/** `onRestored` gets the id of a document that was restored on its own. */
export function useTrashActions(
  folderNames: ReadonlyMap<string, string>,
  onRestored: (documentId?: string) => Promise<void>,
): TrashActions {
  const [busyId, setBusyId] = useState<string | null>(null);

  const run = async (id: string, failure: string, action: () => Promise<void>) => {
    setBusyId(id);
    try {
      await action();
      await refreshTrash();
    } catch (error) {
      toast.error(failure, { id: TOAST_ID, description: historyErrorMessage(error) });
    } finally {
      setBusyId(null);
    }
  };

  const describePlace = ({ folderId }: DeletedDocument) => {
    const folderName = folderId !== null && folderNames.get(folderId);
    return folderName ? `Back in ${folderName}.` : 'Restored to the top level.';
  };

  return {
    busyId,

    restore: (entry) =>
      void run(entry.id, `Could not restore “${entry.name}”`, async () => {
        const [documentId] = await getRepositories().history.restoreDeleted(entry.id);
        const isDocument = entry.type === 'document';
        await onRestored(isDocument ? documentId : undefined);
        const description = isDocument ? describePlace(entry.document) : undefined;
        toast.success(`Restored “${entry.name}”`, { id: TOAST_ID, description });
      }),

    purge: (entry) =>
      void run(entry.id, `Could not delete “${entry.name}”`, async () => {
        await getRepositories().history.purgeDeleted(entry.id);
        toast.info(`Permanently deleted “${entry.name}”`, { id: TOAST_ID });
      }),

    empty: () =>
      void run(EVERYTHING, 'Could not empty Recently deleted', async () => {
        await getRepositories().history.emptyDeleted();
        toast.info('Emptied Recently deleted', { id: TOAST_ID });
      }),
  };
}
