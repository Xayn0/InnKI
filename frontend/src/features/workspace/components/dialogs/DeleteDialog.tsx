import { useEffect } from 'react';
import { subtreeIds } from '@/services/persistence';
import { ConfirmDialog } from '@/shared/ui';
import { deleteForGood, deleteItems, dismissDeleteMessage } from '../../actions/deleteItems';
import { dismissMoveMessage } from '../../actions/moveItems';
import type { LibraryItem } from '../../model/library';
import { describeItems } from '../../model/moving';
import { useLibraryStore } from '../../state/libraryStore';

interface DeleteDialogProps {
  /** None of them is inside another one. */
  items: LibraryItem[];
  /** Why the items cannot go to Recently deleted. Without it, they can be restored from there. */
  whyForGood?: string;
  onClose: () => void;
}

export function DeleteDialog({ items, whyForGood, onClose }: DeleteDialogProps) {
  const contentCount = useContentCount(items);
  useEffect(() => {
    dismissMoveMessage();
    dismissDeleteMessage();
  }, []);

  const contents = contentCount === 1 ? 'document' : `${contentCount} documents`;
  const alsoDeleted = contentCount > 0 ? `This also deletes the ${contents} inside. ` : '';
  const [it, name] = [items.length === 1 ? 'it' : 'them', describeItems(items)];

  if (whyForGood !== undefined) {
    return (
      <ConfirmDialog
        open
        onOpenChange={onClose}
        title={`Delete ${name} permanently?`}
        description={`${whyForGood} ${alsoDeleted}If you delete ${it} now, you cannot restore ${it}.`}
        confirmLabel="Delete permanently"
        tone="danger"
        onConfirm={() => void deleteForGood(items)}
      />
    );
  }
  return (
    <ConfirmDialog
      open
      onOpenChange={onClose}
      title={`Delete ${name}?`}
      description={`${alsoDeleted}You can restore ${it} from Recently deleted for 30 days.`}
      confirmLabel={`Delete ${describeKind(items)}`}
      tone="danger"
      onConfirm={() => void deleteItems(items)}
    />
  );
}

function describeKind(items: LibraryItem[]): string {
  const [item] = items;
  if (!item || items.length > 1) return `${items.length} items`;
  if (item.type === 'folder') return item.parentId === null ? 'notebook' : 'folder';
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
