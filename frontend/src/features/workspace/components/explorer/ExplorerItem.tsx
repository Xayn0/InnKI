import { Circle, CircleCheck, Folder, FolderOpen } from 'lucide-react';
import { memo, type MouseEvent } from 'react';
import { cn } from '@/shared/lib/cn';
import { renameItem } from '../../actions/libraryActions';
import type { ExplorerRow } from '../../model/library';
import { useUiStore } from '../../state/uiStore';
import { DocumentIcon } from '../DocumentIcon';
import { NameInput } from '../NameInput';
import { FolderArrow } from './FolderArrow';
import { ItemContextMenu, ItemMoreButton } from './ItemMenus';

interface ExplorerItemProps {
  row: ExplorerRow;
  /** The document is the one the user works on. */
  isCurrent: boolean;
  isSelected: boolean;
  /** False for a selected row that stands out already. */
  showsSelection: boolean;
  /** The one row that Tab reaches; arrow keys move between rows. */
  isTabStop: boolean;
  /** A tap chooses the item, see `explorerStore`. */
  isChoosing: boolean;
  isDragged: boolean;
  /** Without any folders, no row needs room for the arrow that expands them. */
  hasFolders: boolean;
  onClick: (event: MouseEvent, row: ExplorerRow) => void;
}

const INDENT_REM = 1;

export const ExplorerItem = memo(function ExplorerItem({
  row,
  isCurrent,
  isSelected,
  showsSelection,
  isTabStop,
  isChoosing,
  isDragged,
  hasFolders,
  onClick,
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
        aria-selected={isSelected}
        aria-current={isCurrent || undefined}
        aria-posinset={position}
        aria-setsize={siblingCount}
        aria-label={item.name}
        data-item-id={item.id}
        tabIndex={isTabStop ? 0 : -1}
        onClick={(event) => onClick(event, row)}
        style={{ paddingLeft: `${(level - 1) * INDENT_REM + (hasFolders ? 0.25 : 0.5)}rem` }}
        className={cn(
          'group/item flex h-(--row-height) items-center gap-1.5 rounded-md pr-0.5 text-fg select-none [-webkit-touch-callout:none] focus-visible:-outline-offset-2',
          isCurrent && 'font-medium',
          showsSelection
            ? 'bg-accent-soft'
            : isCurrent
              ? 'bg-surface-active'
              : 'hover:bg-surface-hover active:bg-surface-active data-[state=open]:bg-surface-hover',
          isDragged && 'opacity-40',
        )}
      >
        {hasFolders && <FolderArrow row={row} isChoosing={isChoosing} />}
        {/* Dragging starts here. The rest of the row belongs to the selection rectangle. */}
        <span
          data-item-grip
          className={cn('flex min-w-0 items-center gap-1.5', isRenaming && 'flex-1')}
        >
          <ItemIcon row={row} />
          {isRenaming ? (
            <NameInput
              name={item.name}
              onSubmit={(name) => void renameItem(item, name)}
              onClose={stopRenaming}
            />
          ) : (
            <span className="min-w-0 truncate" title={item.name}>
              {item.name}
            </span>
          )}
        </span>
        {isChoosing && <ChoiceMark isSelected={isSelected} />}
        {!isRenaming && !isChoosing && (
          // Clicks and presses on the button must not reach the row behind it.
          <span
            onClick={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
            className="ml-auto"
          >
            <ItemMoreButton
              item={item}
              className={cn(
                'opacity-0 group-hover/item:opacity-100 group-focus-visible/item:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100',
                // Touch has no hover. A button on every row would crowd out the names, so the other
                // documents show their menu once they are open, or on a long press.
                isCurrent || item.type === 'folder'
                  ? 'pointer-coarse:opacity-100'
                  : 'pointer-coarse:hidden',
              )}
            />
          </span>
        )}
      </div>
    </ItemContextMenu>
  );
});

function ItemIcon({ row: { item, expanded } }: { row: ExplorerRow }) {
  if (item.type === 'document') return <DocumentIcon kind={item.kind} className="text-fg-muted" />;
  const Icon = expanded ? FolderOpen : Folder;
  return <Icon aria-hidden className="size-4 shrink-0 text-fg-muted" />;
}

function ChoiceMark({ isSelected }: { isSelected: boolean }) {
  const Icon = isSelected ? CircleCheck : Circle;
  return (
    <Icon
      aria-hidden
      className={cn(
        'mx-2.5 ml-auto size-5 shrink-0',
        isSelected ? 'text-accent' : 'text-fg-subtle',
      )}
    />
  );
}
