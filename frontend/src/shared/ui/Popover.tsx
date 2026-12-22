/** Small non-modal panel anchored to a trigger, or to any point through `PopoverAnchor`. */
import * as RadixPopover from '@radix-ui/react-popover';
import { cn } from '@/shared/lib/cn';
import { keepOpenForToasts } from './keepOpenForToasts';

export const Popover = RadixPopover.Root;
export const PopoverTrigger = RadixPopover.Trigger;
export const PopoverAnchor = RadixPopover.Anchor;
export const PopoverClose = RadixPopover.Close;

export function PopoverContent({ className, ...props }: RadixPopover.PopoverContentProps) {
  return (
    <RadixPopover.Portal>
      <RadixPopover.Content
        sideOffset={6}
        collisionPadding={8}
        onInteractOutside={keepOpenForToasts}
        className={cn(
          'z-50 max-h-(--radix-popover-content-available-height) max-w-[calc(100vw-1rem)] origin-(--radix-popover-content-transform-origin) overflow-y-auto rounded-lg bg-surface-raised p-3 text-sm text-fg shadow-popover outline-none',
          'data-[state=closed]:animate-fade-out data-[state=open]:animate-pop-in',
          className,
        )}
        {...props}
      />
    </RadixPopover.Portal>
  );
}
