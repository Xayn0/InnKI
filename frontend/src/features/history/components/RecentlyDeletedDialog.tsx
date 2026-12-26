import { useEffect } from 'react';
import { refreshTrash, useTrashStore } from '../state/trashStore';
import { Loaded } from './Loaded';
import { RecentlyDeletedList } from './RecentlyDeletedList';
import { TallDialog } from './TallDialog';

interface RecentlyDeletedDialogProps {
  folderNames: ReadonlyMap<string, string>;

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
