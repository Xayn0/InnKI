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
import { keepFocusForRenaming } from '../keepFocusForRenaming';
import { itemActions } from './itemActions';

/** Opens the item's menu on right click, long press or the menu key anywhere on `children`. */
export function ItemContextMenu({ item, children }: { item: LibraryItem; children: ReactElement }) {
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      <ContextMenuContent onCloseAutoFocus={keepFocusForRenaming}>
        <ContextMenuItems item={item} />
      </ContextMenuContent>
    </ContextMenu>
  );
}

/** The same menu behind a visible button, for people who do not know about the long press. */
export function ItemMoreButton({ item, className }: { item: LibraryItem; className?: string }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <IconButton label={`More for ${item.name}`} size="sm" tabIndex={-1} className={className}>
          <MoreHorizontal />
        </IconButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent onCloseAutoFocus={keepFocusForRenaming}>
        <DropdownMenuItems item={item} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// The lists are components of their own, so that they are built when a menu opens, not per row.

function ContextMenuItems({ item }: { item: LibraryItem }) {
  return itemActions(item).map(({ label, icon: Icon, shortcut, tone, startsGroup, run }) => (
    <Fragment key={label}>
      {startsGroup && <ContextMenuSeparator />}
      <ContextMenuItem icon={<Icon />} shortcut={shortcut} tone={tone} onSelect={run}>
        {label}
      </ContextMenuItem>
    </Fragment>
  ));
}

function DropdownMenuItems({ item }: { item: LibraryItem }) {
  return itemActions(item).map(({ label, icon: Icon, shortcut, tone, startsGroup, run }) => (
    <Fragment key={label}>
      {startsGroup && <DropdownMenuSeparator />}
      <DropdownMenuItem icon={<Icon />} shortcut={shortcut} tone={tone} onSelect={run}>
        {label}
      </DropdownMenuItem>
    </Fragment>
  ));
}
