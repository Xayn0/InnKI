import { MoreHorizontal } from 'lucide-react';
import { Fragment, type ReactElement } from 'react';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  IconButton,
} from '@/shared/ui';
import type { LibraryItem } from '../../model/library';
import { selectedItems, selectForAction, useExplorerStore } from '../../state/explorerStore';
import { keepFocusForRenaming } from '../keepFocusForRenaming';
import { itemActions } from './itemActions';

/**
 * Opens a menu on right click, long press or the menu key anywhere on `children`. It is about the
 * whole selection if the item belongs to it.
 */
export function ItemContextMenu({ item, children }: { item: LibraryItem; children: ReactElement }) {
  return (
    <ContextMenu {...useItemMenu(item, 'context')}>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent onCloseAutoFocus={keepFocusForRenaming}>
        <ContextMenuItems />
      </ContextMenuContent>
    </ContextMenu>
  );
}

/** The same menu behind a visible button, for people who do not know about the long press. */
export function ItemMoreButton({ item, className }: { item: LibraryItem; className?: string }) {
  return (
    <DropdownMenu {...useItemMenu(item, 'more')}>
      <DropdownMenuTrigger asChild>
        <IconButton label={`More for ${item.name}`} size="sm" tabIndex={-1} className={className}>
          <MoreHorizontal />
        </IconButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent onCloseAutoFocus={keepFocusForRenaming}>
        <DropdownMenuItems />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Kept in the store, because a drag that grows out of a long press closes the menu again. */
function useItemMenu(item: LibraryItem, kind: 'context' | 'more') {
  const open = useExplorerStore(
    ({ openMenu }) => openMenu?.itemId === item.id && openMenu.kind === kind,
  );
  const onOpenChange = (isOpening: boolean) => {
    if (isOpening) selectForAction(item);
    useExplorerStore.setState({ openMenu: isOpening ? { itemId: item.id, kind } : null });
  };
  return { open, onOpenChange };
}

// The lists are components of their own, so that they are built when a menu opens, not per row.

function ContextMenuItems() {
  return itemActions(selectedItems()).map(
    ({ label, icon: Icon, shortcut, tone, startsGroup, run }) => (
      <Fragment key={label}>
        {startsGroup && <ContextMenuSeparator />}
        <ContextMenuItem icon={<Icon />} shortcut={shortcut} tone={tone} onSelect={run}>
          {label}
        </ContextMenuItem>
      </Fragment>
    ),
  );
}

function DropdownMenuItems() {
  return itemActions(selectedItems()).map(
    ({ label, icon: Icon, shortcut, tone, startsGroup, run }) => (
      <Fragment key={label}>
        {startsGroup && <DropdownMenuSeparator />}
        <DropdownMenuItem icon={<Icon />} shortcut={shortcut} tone={tone} onSelect={run}>
          {label}
        </DropdownMenuItem>
      </Fragment>
    ),
  );
}
