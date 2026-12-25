/** Quiet entry at the bottom of the explorer opening "Recently deleted". */
import { Trash2 } from 'lucide-react';
import { useTrashStore } from '../state/trashStore';

interface RecentlyDeletedEntryProps {
  onOpen: () => void;
  /** Shows nothing at all while there is nothing in it. */
  hidesWhenEmpty?: boolean;
}

export function RecentlyDeletedEntry({
  onOpen,
  hidesWhenEmpty = false,
}: RecentlyDeletedEntryProps) {
  const count = useTrashStore(({ trash }) => (trash.status === 'ready' ? trash.value.length : 0));

  if (hidesWhenEmpty && count === 0) return null;
  return (
    <div className="shrink-0 px-2 py-1">
      <button
        type="button"
        onClick={onOpen}
        className="pressable flex h-7.5 w-full items-center gap-2 rounded-md px-2 text-fg-muted hover:bg-surface-hover hover:text-fg active:bg-surface-active pointer-coarse:h-10"
      >
        <Trash2 aria-hidden className="size-4 shrink-0" />
        <span className="flex-1 text-left">Recently deleted</span>
        {count > 0 && (
          <span className="text-xs text-fg-subtle tabular-nums" aria-label={`${count} items`}>
            {count}
          </span>
        )}
      </button>
    </div>
  );
}
