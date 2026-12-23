import { subtreeIds } from '@/services/persistence';
import { ConfirmDialog } from '@/shared/ui';
import { deleteItem } from '../../actions/libraryActions';
import type { LibraryItem } from '../../model/library';
import { useLibraryStore } from '../../state/libraryStore';

interface DeleteDialogProps {
  item: LibraryItem;
  onClose: () => void;
}

export function DeleteDialog({ item, onClose }: DeleteDialogProps) {
  const contentCount = useContentCount(item);
  const kind = item.type === 'folder' ? 'folder' : item.kind === 'pdf' ? 'PDF' : 'draft';

  return (
    <ConfirmDialog
      open
      onOpenChange={onClose}
      title={`Delete “${item.name}”?`}
      description={
        contentCount > 0
          ? `This also deletes the ${contentCount === 1 ? 'document' : `${contentCount} documents`} inside. It cannot be undone.`
          : 'This cannot be undone.'
      }
      confirmLabel={`Delete ${kind}`}
      tone="danger"
      onConfirm={() => void deleteItem(item)}
    />
  );
}

/** How many documents a folder contains, including its subfolders. */
function useContentCount(item: LibraryItem): number {
  return useLibraryStore(({ folders, documents }) => {
    if (item.type !== 'folder') return 0;
    const subtree = subtreeIds(folders, item.id);
    return documents.filter(({ folderId }) => folderId !== null && subtree.has(folderId)).length;
  });
}
