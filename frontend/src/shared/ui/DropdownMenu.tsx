/** Menu opened from a button. Same item API as `ContextMenu`, plus radio and checkbox items. */
import * as RadixMenu from '@radix-ui/react-dropdown-menu';
import { Check, ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/shared/lib/cn';
import { MenuItemContent, type MenuItemContentProps } from './MenuItemContent';
import {
  menuContentClass,
  menuItemClass,
  menuItemToneClass,
  menuLabelClass,
  menuSeparatorClass,
} from './menuStyles';

const contentClass = cn(
  menuContentClass,
  'max-h-(--radix-dropdown-menu-content-available-height) origin-(--radix-dropdown-menu-content-transform-origin)',
);

export const DropdownMenu = RadixMenu.Root;
export const DropdownMenuTrigger = RadixMenu.Trigger;
export const DropdownMenuRadioGroup = RadixMenu.RadioGroup;
export const DropdownMenuSub = RadixMenu.Sub;

export function DropdownMenuContent({ className, ...props }: RadixMenu.DropdownMenuContentProps) {
  return (
    <RadixMenu.Portal>
      <RadixMenu.Content
        align="start"
        sideOffset={4}
        collisionPadding={8}
        className={cn(contentClass, className)}
        {...props}
      />
    </RadixMenu.Portal>
  );
}

interface DropdownMenuItemProps
  extends Omit<RadixMenu.DropdownMenuItemProps, 'children' | 'asChild'>, MenuItemContentProps {
  tone?: keyof typeof menuItemToneClass;
}

export function DropdownMenuItem({
  icon,
  shortcut,
  tone = 'default',
  className,
  children,
  ...props
}: DropdownMenuItemProps) {
  return (
    <RadixMenu.Item className={cn(menuItemClass, menuItemToneClass[tone], className)} {...props}>
      <MenuItemContent icon={icon} shortcut={shortcut}>
        {children}
      </MenuItemContent>
    </RadixMenu.Item>
  );
}

export function DropdownMenuCheckboxItem({
  className,
  children,
  ...props
}: RadixMenu.DropdownMenuCheckboxItemProps) {
  return (
    <RadixMenu.CheckboxItem className={cn(menuItemClass, className)} {...props}>
      <CheckedRow>{children}</CheckedRow>
    </RadixMenu.CheckboxItem>
  );
}

export function DropdownMenuRadioItem({
  className,
  children,
  ...props
}: RadixMenu.DropdownMenuRadioItemProps) {
  return (
    <RadixMenu.RadioItem className={cn(menuItemClass, className)} {...props}>
      <CheckedRow>{children}</CheckedRow>
    </RadixMenu.RadioItem>
  );
}

function CheckedRow({ children }: { children: ReactNode }) {
  return (
    <>
      <span className="min-w-0 flex-1">{children}</span>
      <span className="size-4 shrink-0">
        <RadixMenu.ItemIndicator>
          <Check className="size-4 text-accent" />
        </RadixMenu.ItemIndicator>
      </span>
    </>
  );
}

export function DropdownMenuSubTrigger({
  icon,
  className,
  children,
  ...props
}: Omit<RadixMenu.DropdownMenuSubTriggerProps, 'asChild'> & Pick<MenuItemContentProps, 'icon'>) {
  return (
    <RadixMenu.SubTrigger className={cn(menuItemClass, className)} {...props}>
      <MenuItemContent icon={icon}>{children}</MenuItemContent>
      <ChevronRight className="size-4 shrink-0 text-fg-subtle" aria-hidden />
    </RadixMenu.SubTrigger>
  );
}

export function DropdownMenuSubContent({
  className,
  ...props
}: RadixMenu.DropdownMenuSubContentProps) {
  return (
    <RadixMenu.Portal>
      <RadixMenu.SubContent
        sideOffset={2}
        alignOffset={-4}
        collisionPadding={8}
        className={cn(contentClass, className)}
        {...props}
      />
    </RadixMenu.Portal>
  );
}

export function DropdownMenuLabel({ children }: { children: ReactNode }) {
  return <RadixMenu.Label className={menuLabelClass}>{children}</RadixMenu.Label>;
}

export function DropdownMenuSeparator() {
  return <RadixMenu.Separator className={menuSeparatorClass} />;
}
