/** Shows what was deleted in the last 30 days, to restore it or to delete it for good. */
import { useEffect } from 'react';
import { refreshTrash, useTrashStore } from '../state/trashStore';
import { Loaded } from './Loaded';
import { RecentlyDeletedList } from './RecentlyDeletedList';
import { TallDialog } from './TallDialog';

interface RecentlyDeletedDialogProps {
  /** The names of the folders that are not deleted, by their ids. */
  folderNames: ReadonlyMap<string, string>;
  /** Gets the id of a document that was restored on its own. */
  onRestored: (documentId?: string) => Promise<void>;
  onClose: () => void;
}

export function RecentlyDeletedDialog({
  folderNames,
  onRestored,
  onClose,
}: RecentlyDeletedDialogProps) {
  const trash = useTrashStore((s) => s.trash);
  useEffect(() => void refreshTrash(), []);

  return (
    <TallDialog
      title="Recently deleted"
      description="Deleted documents and folders stay here for 30 days before they are removed permanently."
      className="top-[8dvh] h-[min(34rem,84dvh)] max-sm:top-[4dvh] max-sm:h-[92dvh]"
      onClose={onClose}
    >
      <Loaded
        state={trash}
        loadingLabel="Loading recently deleted items"
        failureTitle="Recently deleted is not available"
        onRetry={() => void refreshTrash()}
      >
        {(entries) => (
          <RecentlyDeletedList
            entries={entries}
            folderNames={folderNames}
            onRestored={onRestored}
          />
        )}
      </Loaded>
    </TallDialog>
  );
}
