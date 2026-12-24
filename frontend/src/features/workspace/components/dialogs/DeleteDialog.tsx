import { useEffect } from 'react';
import { subtreeIds } from '@/services/persistence';
import { ConfirmDialog } from '@/shared/ui';
import { deleteItems, dismissDeleteMessage } from '../../actions/libraryActions';
import { dismissMoveMessage } from '../../actions/moveItems';
import type { LibraryItem } from '../../model/library';
import { describeItems } from '../../model/moving';
import { useLibraryStore } from '../../state/libraryStore';

interface DeleteDialogProps {
  /** None of them is inside another one. */
  items: LibraryItem[];
  onClose: () => void;
}

export function DeleteDialog({ items, onClose }: DeleteDialogProps) {
  const contentCount = useContentCount(items);
  useEffect(() => {
    dismissMoveMessage();
    dismissDeleteMessage();
  }, []);

  return (
    <ConfirmDialog
      open
      onOpenChange={onClose}
      title={`Delete ${describeItems(items)}?`}
      description={
        contentCount > 0
          ? `This also deletes the ${contentCount === 1 ? 'document' : `${contentCount} documents`} inside. You can restore ${items.length === 1 ? 'it' : 'them'} from Recently deleted for 30 days.`
          : `You can restore ${items.length === 1 ? 'it' : 'them'} from Recently deleted for 30 days.`
      }
      confirmLabel={`Delete ${describeKind(items)}`}
      tone="danger"
      onConfirm={() => void deleteItems(items)}
    />
  );
}

function describeKind(items: LibraryItem[]): string {
  const [item] = items;
  if (!item || items.length > 1) return `${items.length} items`;
  if (item.type === 'folder') return 'folder';
  return item.kind === 'pdf' ? 'PDF' : 'draft';
}

/** How many documents the folders among the items contain, including those in subfolders. */
function useContentCount(items: LibraryItem[]): number {
  return useLibraryStore(({ folders, documents }) => {
    const deleted = new Set(
      items.flatMap(({ type, id }) => (type === 'folder' ? [...subtreeIds(folders, id)] : [])),
    );
    return documents.filter(({ folderId }) => folderId !== null && deleted.has(folderId)).length;
  });
}
