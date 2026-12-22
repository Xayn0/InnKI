/** Right-click menu; Radix also opens it on a long press with touch or pen. */
import * as RadixMenu from '@radix-ui/react-context-menu';
import { ChevronRight } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { MenuItemContent, type MenuItemContentProps } from './MenuItemContent';
import {
  menuContentClass,
  menuItemClass,
  menuItemToneClass,
  menuSeparatorClass,
} from './menuStyles';

const contentClass = cn(
  menuContentClass,
  'max-h-(--radix-context-menu-content-available-height) origin-(--radix-context-menu-content-transform-origin)',
);

export const ContextMenu = RadixMenu.Root;
export const ContextMenuTrigger = RadixMenu.Trigger;
export const ContextMenuSub = RadixMenu.Sub;

export function ContextMenuContent({ className, ...props }: RadixMenu.ContextMenuContentProps) {
  return (
    <RadixMenu.Portal>
      <RadixMenu.Content collisionPadding={8} className={cn(contentClass, className)} {...props} />
    </RadixMenu.Portal>
  );
}

interface ContextMenuItemProps
  extends Omit<RadixMenu.ContextMenuItemProps, 'children' | 'asChild'>, MenuItemContentProps {
  tone?: keyof typeof menuItemToneClass;
}

export function ContextMenuItem({
  icon,
  shortcut,
  tone = 'default',
  className,
  children,
  ...props
}: ContextMenuItemProps) {
  return (
    <RadixMenu.Item className={cn(menuItemClass, menuItemToneClass[tone], className)} {...props}>
      <MenuItemContent icon={icon} shortcut={shortcut}>
        {children}
      </MenuItemContent>
    </RadixMenu.Item>
  );
}

export function ContextMenuSubTrigger({
  icon,
  className,
  children,
  ...props
}: Omit<RadixMenu.ContextMenuSubTriggerProps, 'asChild'> & Pick<MenuItemContentProps, 'icon'>) {
  return (
    <RadixMenu.SubTrigger className={cn(menuItemClass, className)} {...props}>
      <MenuItemContent icon={icon}>{children}</MenuItemContent>
      <ChevronRight className="size-4 shrink-0 text-fg-subtle" aria-hidden />
    </RadixMenu.SubTrigger>
  );
}

export function ContextMenuSubContent({
  className,
  ...props
}: RadixMenu.ContextMenuSubContentProps) {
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

export function ContextMenuSeparator() {
  return <RadixMenu.Separator className={menuSeparatorClass} />;
}
