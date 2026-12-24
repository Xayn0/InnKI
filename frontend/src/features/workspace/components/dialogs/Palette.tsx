/** Searchable list in a dialog. Quick open, the command palette and "Move to" are built on it. */
import { Command, defaultFilter } from 'cmdk';
import { Search } from 'lucide-react';
import type { ReactNode } from 'react';
import { Dialog, DialogContent } from '@/shared/ui';
import { keepFocusForRenaming } from '../keepFocusForRenaming';

interface PaletteProps {
  title: string;
  placeholder: string;
  emptyText: string;
  onClose: () => void;
  /** `PaletteItem`s. */
  children: ReactNode;
  /** Shown below the list. */
  footer?: ReactNode;
}

export function Palette({
  title,
  placeholder,
  emptyText,
  onClose,
  children,
  footer,
}: PaletteProps) {
  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent
        bare
        title={title}
        onCloseAutoFocus={keepFocusForRenaming}
        // Opened by keyboard many times a day, where an animation would only be in the way.
        className="flex max-h-[min(26rem,70dvh)] flex-col overflow-hidden data-[state=open]:animate-none"
      >
        <Command loop label={title} filter={scoreItem} className="flex min-h-0 flex-col">
          <div className="flex shrink-0 items-center gap-2.5 border-b border-border px-3.5">
            <Search aria-hidden className="size-4 shrink-0 text-fg-subtle" />
            <Command.Input
              placeholder={placeholder}
              className="h-11 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-fg-muted"
            />
          </div>
          <Command.List className="min-h-0 overflow-y-auto overscroll-contain p-1.5">
            <Command.Empty className="px-3 py-6 text-center text-fg-muted">
              {emptyText}
            </Command.Empty>
            {children}
          </Command.List>
        </Command>
        {footer}
      </DialogContent>
    </Dialog>
  );
}

interface PaletteItemProps {
  id: string;
  /** What the search looks at. */
  searchText: string;
  icon: ReactNode;
  /** Secondary information at the end of the row. */
  detail?: ReactNode;
  onSelect: () => void;
  children: ReactNode;
}

export function PaletteItem({
  id,
  searchText,
  icon,
  detail,
  onSelect,
  children,
}: PaletteItemProps) {
  return (
    <Command.Item
      value={id}
      keywords={[searchText]}
      onSelect={onSelect}
      className="flex min-h-9 cursor-default items-center gap-2.5 rounded-md px-2.5 select-none data-[selected=true]:bg-surface-hover pointer-coarse:min-h-11"
    >
      <span aria-hidden className="shrink-0 text-fg-muted [&_svg]:size-4">
        {icon}
      </span>
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {detail && (
        <span className="max-w-1/2 shrink-0 truncate text-xs text-fg-muted">{detail}</span>
      )}
    </Command.Item>
  );
}

/** Items are identified by their id, which must not count as a match for what the user types. */
function scoreItem(_id: string, search: string, keywords: string[] = []): number {
  return defaultFilter(keywords.join(' '), search);
}
