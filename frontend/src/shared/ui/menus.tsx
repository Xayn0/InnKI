import * as RadixContextMenu from '@radix-ui/react-context-menu';
import * as RadixDropdownMenu from '@radix-ui/react-dropdown-menu';
import { Check } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { cn } from '@/shared/lib/cn';
import { Kbd } from './layout';

const CONTENT_CLASS =
  'z-50 max-w-80 min-w-48 overflow-y-auto overscroll-contain rounded-lg bg-surface-raised p-1 text-sm text-fg shadow-popover outline-none data-[state=closed]:animate-fade-out data-[state=open]:animate-pop-in';
const ITEM_CLASS =
  'relative flex min-h-7.5 cursor-default items-center gap-2 rounded-md px-2 py-1 outline-none select-none active:bg-surface-active data-disabled:pointer-events-none data-disabled:opacity-50 data-highlighted:bg-surface-hover data-[state=open]:bg-surface-hover pointer-coarse:min-h-10 pointer-coarse:px-3';
const TONES = {
  default: '',
  danger: 'text-danger active:bg-danger-soft data-highlighted:bg-danger-soft',
};
const SEPARATOR_CLASS = 'mx-1 my-1 h-px bg-border';
const LABEL_CLASS = 'px-2 pt-1.5 pb-1 text-xs font-medium text-fg-muted pointer-coarse:px-3';

interface MenuItemContentProps {
  icon?: ReactNode;
  shortcut?: string;
  children: ReactNode;
}

function MenuItemContent({ icon, shortcut, children }: MenuItemContentProps) {
  return (
    <>
      {icon && <span className="shrink-0 opacity-70 [&_svg]:size-4">{icon}</span>}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {shortcut && <Kbd shortcut={shortcut} className="pl-4 pointer-coarse:hidden" />}
    </>
  );
}

function CheckedRow({ children }: { children: ReactNode }) {
  return (
    <>
      <span className="min-w-0 flex-1">{children}</span>
      <span className="size-4 shrink-0">
        <RadixDropdownMenu.ItemIndicator>
          <Check className="size-4 text-accent" />
        </RadixDropdownMenu.ItemIndicator>
      </span>
    </>
  );
}

export const ContextMenu = RadixContextMenu.Root;
export const ContextMenuTrigger = RadixContextMenu.Trigger;

export function ContextMenuContent({
  className,
  ...props
}: RadixContextMenu.ContextMenuContentProps) {
  return (
    <RadixContextMenu.Portal>
      <RadixContextMenu.Content
        collisionPadding={8}
        className={cn(
          CONTENT_CLASS,
          'max-h-(--radix-context-menu-content-available-height) origin-(--radix-context-menu-content-transform-origin)',
          className,
        )}
        {...props}
      />
    </RadixContextMenu.Portal>
  );
}

export function ContextMenuItem({
  icon,
  shortcut,
  tone = 'default',
  className,
  children,
  ...props
}: Omit<RadixContextMenu.ContextMenuItemProps, 'children' | 'asChild'> &
  MenuItemContentProps & { tone?: keyof typeof TONES }) {
  return (
    <RadixContextMenu.Item className={cn(ITEM_CLASS, TONES[tone], className)} {...props}>
      <MenuItemContent icon={icon} shortcut={shortcut}>
        {children}
      </MenuItemContent>
    </RadixContextMenu.Item>
  );
}

export function ContextMenuSeparator() {
  return <RadixContextMenu.Separator className={SEPARATOR_CLASS} />;
}

export const DropdownMenu = RadixDropdownMenu.Root;
export const DropdownMenuTrigger = RadixDropdownMenu.Trigger;
export const DropdownMenuRadioGroup = RadixDropdownMenu.RadioGroup;

export function DropdownMenuContent({
  className,
  ...props
}: ComponentProps<typeof RadixDropdownMenu.Content>) {
  return (
    <RadixDropdownMenu.Portal>
      <RadixDropdownMenu.Content
        align="start"
        sideOffset={4}
        collisionPadding={8}
        className={cn(
          CONTENT_CLASS,
          'max-h-(--radix-dropdown-menu-content-available-height) origin-(--radix-dropdown-menu-content-transform-origin)',
          className,
        )}
        {...props}
      />
    </RadixDropdownMenu.Portal>
  );
}

export function DropdownMenuItem({
  icon,
  shortcut,
  tone = 'default',
  className,
  children,
  ...props
}: Omit<RadixDropdownMenu.DropdownMenuItemProps, 'children' | 'asChild'> &
  MenuItemContentProps & { tone?: keyof typeof TONES }) {
  return (
    <RadixDropdownMenu.Item className={cn(ITEM_CLASS, TONES[tone], className)} {...props}>
      <MenuItemContent icon={icon} shortcut={shortcut}>
        {children}
      </MenuItemContent>
    </RadixDropdownMenu.Item>
  );
}

export function DropdownMenuCheckboxItem({
  className,
  children,
  ...props
}: RadixDropdownMenu.DropdownMenuCheckboxItemProps) {
  return (
    <RadixDropdownMenu.CheckboxItem className={cn(ITEM_CLASS, className)} {...props}>
      <CheckedRow>{children}</CheckedRow>
    </RadixDropdownMenu.CheckboxItem>
  );
}

export function DropdownMenuRadioItem({
  className,
  children,
  ...props
}: RadixDropdownMenu.DropdownMenuRadioItemProps) {
  return (
    <RadixDropdownMenu.RadioItem className={cn(ITEM_CLASS, className)} {...props}>
      <CheckedRow>{children}</CheckedRow>
    </RadixDropdownMenu.RadioItem>
  );
}

export function DropdownMenuLabel({ children }: { children: ReactNode }) {
  return <RadixDropdownMenu.Label className={LABEL_CLASS}>{children}</RadixDropdownMenu.Label>;
}

export function DropdownMenuSeparator() {
  return <RadixDropdownMenu.Separator className={SEPARATOR_CLASS} />;
}
