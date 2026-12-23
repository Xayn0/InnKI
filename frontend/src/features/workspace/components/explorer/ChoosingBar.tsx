import { FolderInput, Share, Trash2, X } from 'lucide-react';
import { IconButton } from '@/shared/ui';
import { shareItems } from '../../actions/shareActions';
import { selectedItems, useExplorerStore } from '../../state/explorerStore';
import { useUiStore } from '../../state/uiStore';
import { useExplorerRows } from './useExplorerRows';

/** Takes the place of the explorer's heading while the user chooses items by tapping them. */
export function ChoosingBar() {
  const { ids } = useExplorerStore((s) => s.selection);
  // What a closed folder hides is left out, as in `selectedItems`.
  const count = useExplorerRows().filter(({ item }) => ids.has(item.id)).length;
  const clear = useExplorerStore((s) => s.clear);
  const openDialog = useUiStore((s) => s.openDialog);

  return (
    <div role="toolbar" aria-label="Selected items" className="flex flex-1 items-center">
      <p aria-live="polite" className="flex-1 text-xs font-medium text-fg">
        {count} selected
      </p>
      <IconButton
        label="Share as file"
        size="sm"
        disabled={count === 0}
        onClick={() => void shareItems(selectedItems())}
      >
        <Share />
      </IconButton>
      <IconButton
        label="Move to…"
        size="sm"
        disabled={count === 0}
        onClick={() => openDialog({ type: 'move', items: selectedItems() })}
      >
        <FolderInput />
      </IconButton>
      <IconButton
        label="Delete"
        size="sm"
        disabled={count === 0}
        onClick={() => openDialog({ type: 'delete', items: selectedItems() })}
      >
        <Trash2 />
      </IconButton>
      <IconButton label="Stop selecting" size="sm" onClick={clear}>
        <X />
      </IconButton>
    </div>
  );
}
