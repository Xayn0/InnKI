import { ChevronRight, FileText, Folder, FolderOpen, PencilLine } from 'lucide-react';
import { memo } from 'react';
import { cn } from '@/shared/lib/cn';
import { renameItem } from '../../actions/libraryActions';
import type { ExplorerRow } from '../../model/library';
import { useUiStore } from '../../state/uiStore';
import { NameInput } from '../NameInput';
import { ItemContextMenu, ItemMoreButton } from './ItemMenus';

interface ExplorerItemProps {
  row: ExplorerRow;
  /** The document is the one the user works on. */
  isCurrent: boolean;
  /** The one row that Tab reaches; arrow keys move between rows. */
  isTabStop: boolean;
  onActivate: (row: ExplorerRow) => void;
}

const INDENT_REM = 1;

export const ExplorerItem = memo(function ExplorerItem({
  row,
  isCurrent,
  isTabStop,
  onActivate,
}: ExplorerItemProps) {
  const { item, level, expanded, position, siblingCount } = row;
  const isRenaming = useUiStore(
    ({ renaming }) => renaming?.place === 'explorer' && renaming.itemId === item.id,
  );
  const stopRenaming = useUiStore((s) => s.stopRenaming);

  return (
    <ItemContextMenu item={item}>
      <div
        role="treeitem"
        aria-level={level}
        aria-expanded={expanded ?? undefined}
        aria-selected={isCurrent}
        aria-posinset={position}
        aria-setsize={siblingCount}
        aria-label={item.name}
        data-item-id={item.id}
        tabIndex={isTabStop ? 0 : -1}
        onClick={() => onActivate(row)}
        style={{ paddingLeft: `${(level - 1) * INDENT_REM + 0.25}rem` }}
        className={cn(
          'group/item flex h-7.5 cursor-default items-center gap-1.5 rounded-md pr-0.5 text-fg select-none [-webkit-touch-callout:none] focus-visible:-outline-offset-2 pointer-coarse:h-10',
          isCurrent
            ? 'bg-surface-active font-medium'
            : 'hover:bg-surface-hover active:bg-surface-active data-[state=open]:bg-surface-hover',
        )}
      >
        <ChevronRight
          aria-hidden
          className={cn(
            'size-4 shrink-0 text-fg-subtle transition-transform duration-150 motion-reduce:transition-none',
            expanded && 'rotate-90',
            expanded === null && 'invisible',
          )}
        />
        <ItemIcon row={row} />
        {isRenaming ? (
          <NameInput
            name={item.name}
            onSubmit={(name) => void renameItem(item, name)}
            onClose={stopRenaming}
          />
        ) : (
          <span className="min-w-0 flex-1 truncate" title={item.name}>
            {item.name}
          </span>
        )}
        {!isRenaming && (
          // Clicks and presses on the button must not reach the row behind it.
          <span
            onClick={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
          >
            <ItemMoreButton
              item={item}
              className="opacity-0 group-hover/item:opacity-100 group-focus-visible/item:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 pointer-coarse:opacity-100"
            />
          </span>
        )}
      </div>
    </ItemContextMenu>
  );
});

function ItemIcon({ row: { item, expanded } }: { row: ExplorerRow }) {
  const className = 'size-4 shrink-0 text-fg-muted';
  if (item.type === 'folder') {
    return expanded ? (
      <FolderOpen aria-hidden className={className} />
    ) : (
      <Folder aria-hidden className={className} />
    );
  }
  return item.kind === 'pdf' ? (
    <FileText aria-hidden className={className} />
  ) : (
    <PencilLine aria-hidden className={className} />
  );
}
