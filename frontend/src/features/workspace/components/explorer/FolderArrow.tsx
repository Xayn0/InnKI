import { ChevronRight } from 'lucide-react';
import type { MouseEvent } from 'react';
import { cn } from '@/shared/lib/cn';
import type { ExplorerRow } from '../../model/library';
import { usePanelStore } from '../../state/panelStore';

interface FolderArrowProps {
  row: ExplorerRow;
  /** Taps on the row choose it, so that only the arrow opens the folder. */
  isChoosing: boolean;
}

/** Tells whether a folder is open. Documents have an empty place there, to line up. */
export function FolderArrow({ row: { item, expanded }, isChoosing }: FolderArrowProps) {
  const toggle = (event: MouseEvent) => {
    event.stopPropagation();
    usePanelStore.getState().setFolderExpanded(item.id, !expanded);
  };
  const isButton = isChoosing && expanded !== null;

  return (
    <span
      onClick={isButton ? toggle : undefined}
      className={cn('relative shrink-0', isButton && 'before:absolute before:-inset-3')}
    >
      <ChevronRight
        aria-hidden
        className={cn(
          'size-4 text-fg-subtle transition-transform duration-150 motion-reduce:transition-none',
          expanded && 'rotate-90',
          expanded === null && 'invisible',
        )}
      />
    </span>
  );
}
