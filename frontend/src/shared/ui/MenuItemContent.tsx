import type { ReactNode } from 'react';
import { Kbd } from './Kbd';

export interface MenuItemContentProps {
  icon?: ReactNode;
  /** Shortcut hint, e.g. "Mod+D" (see `Kbd`). */
  shortcut?: string;
  children: ReactNode;
}

/** Inner layout of a menu row, shared by DropdownMenu and ContextMenu. */
export function MenuItemContent({ icon, shortcut, children }: MenuItemContentProps) {
  return (
    <>
      {icon && <span className="shrink-0 opacity-70 [&_svg]:size-4">{icon}</span>}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {shortcut && <Kbd shortcut={shortcut} className="pl-4 pointer-coarse:hidden" />}
    </>
  );
}
