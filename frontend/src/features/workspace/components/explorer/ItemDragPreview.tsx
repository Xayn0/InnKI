import { Ban } from 'lucide-react';
import { useExplorerDragStore, type ItemDropTarget } from '../../state/explorerDragStore';
import { useLibraryStore } from '../../state/libraryStore';
import { DragLabel } from '../DragLabel';

/** Shows what is being dragged and what a drop would do right now. */
export function ItemDragPreview() {
  const items = useExplorerDragStore((s) => s.drag?.items);
  const target = useExplorerDragStore((s) => s.drag?.target ?? null);
  const hint = useDropHint(target);

  const [first] = items ?? [];
  if (!items || !first) return null;
  return (
    <DragLabel store={useExplorerDragStore}>
      {target?.check.type !== 'allowed' && <Ban className="size-3.5 shrink-0 text-fg-muted" />}
      <span className="max-w-36 truncate font-medium">
        {items.length === 1 ? first.name : `${items.length} items`}
      </span>
      {hint && <span className="min-w-0 truncate text-fg-muted">{hint}</span>}
    </DragLabel>
  );
}

function useDropHint(target: ItemDropTarget | null): string | null {
  const folderName = useLibraryStore(
    (s) => s.folders.find(({ id }) => id === target?.folderId)?.name ?? 'top level',
  );
  if (!target) return null;
  if (target.check.type === 'allowed') return `to ${folderName}`;
  return target.check.reason === 'into-itself' ? 'not into itself' : 'already here';
}
