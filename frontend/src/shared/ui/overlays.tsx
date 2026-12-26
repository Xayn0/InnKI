import * as RadixDialog from '@radix-ui/react-dialog';
import * as RadixPopover from '@radix-ui/react-popover';
import * as RadixTooltip from '@radix-ui/react-tooltip';
import { X } from 'lucide-react';
import type { FocusEvent, ReactNode } from 'react';
import { cn } from '@/shared/lib/cn';
import { Button, IconButton } from './controls';
import { Kbd } from './layout';

function keepOpenForToasts(event: Event) {
  if (event.target instanceof Element && event.target.closest('[data-toaster]')) {
    event.preventDefault();
  }
}

export function TooltipProvider({ children }: { children: ReactNode }) {
  return (
    <RadixTooltip.Provider delayDuration={500} skipDelayDuration={300} disableHoverableContent>
      {children}
    </RadixTooltip.Provider>
  );
}

export function Tooltip({
  content,
  shortcut,
  side = 'bottom',
  children,
}: {
  content: ReactNode;
  shortcut?: string;
  side?: RadixTooltip.TooltipContentProps['side'];
  children: ReactNode;
}) {
  return (
    <RadixTooltip.Root>
      <RadixTooltip.Trigger asChild onFocus={ignorePointerFocus}>
        {children}
      </RadixTooltip.Trigger>
      <RadixTooltip.Portal>
        <RadixTooltip.Content
          side={side}
          sideOffset={6}
          collisionPadding={8}
          className="pointer-events-none z-60 flex max-w-64 origin-(--radix-tooltip-content-transform-origin) items-center gap-2 rounded-md bg-surface-raised px-2 py-1 text-xs text-fg shadow-popover select-none data-[state=delayed-open]:animate-pop-in"
        >
          {content}
          {shortcut && <Kbd shortcut={shortcut} />}
        </RadixTooltip.Content>
      </RadixTooltip.Portal>
    </RadixTooltip.Root>
  );
}

function ignorePointerFocus(event: FocusEvent<HTMLElement>) {
  if (!event.currentTarget.matches(':focus-visible')) event.preventDefault();
}

export const Popover = RadixPopover.Root;
export const PopoverTrigger = RadixPopover.Trigger;
export const PopoverAnchor = RadixPopover.Anchor;

export function PopoverContent({ className, ...props }: RadixPopover.PopoverContentProps) {
  return (
    <RadixPopover.Portal>
      <RadixPopover.Content
        sideOffset={6}
        collisionPadding={8}
        onInteractOutside={keepOpenForToasts}
        className={cn(
          'z-50 max-h-(--radix-popover-content-available-height) max-w-[calc(100vw-1rem)] origin-(--radix-popover-content-transform-origin) overflow-y-auto rounded-lg bg-surface-raised p-3 text-sm text-fg shadow-popover outline-none data-[state=closed]:animate-fade-out data-[state=open]:animate-pop-in',
          className,
        )}
        {...props}
      />
    </RadixPopover.Portal>
  );
}

const DIALOG_SIZES = { sm: 'max-w-sm', md: 'max-w-lg', lg: 'max-w-2xl' };

export const Dialog = RadixDialog.Root;
export const DialogClose = RadixDialog.Close;

export function DialogContent({
  title,
  description,
  size = 'md',
  bare = false,
  onOpenAutoFocus,
  onCloseAutoFocus,
  className,
  children,
}: {
  title: string;
  description?: ReactNode;
  size?: keyof typeof DIALOG_SIZES;
  bare?: boolean;
  onOpenAutoFocus?: (event: Event) => void;
  onCloseAutoFocus?: (event: Event) => void;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <RadixDialog.Portal>
      <RadixDialog.Overlay className="fixed inset-0 z-50 bg-scrim data-[state=closed]:animate-fade-out data-[state=open]:animate-fade-in" />
      <RadixDialog.Content
        {...(description ? {} : { 'aria-describedby': undefined })}
        onInteractOutside={keepOpenForToasts}
        onOpenAutoFocus={onOpenAutoFocus}
        onCloseAutoFocus={onCloseAutoFocus}
        className={cn(
          'fixed top-[14dvh] left-1/2 z-50 max-h-[78dvh] w-[calc(100vw-2rem)] -translate-x-1/2 overflow-y-auto overscroll-contain rounded-lg bg-surface-raised text-sm text-fg shadow-popover outline-none data-[state=closed]:animate-fade-out data-[state=open]:animate-pop-in',
          DIALOG_SIZES[size],
          !bare && 'p-5',
          className,
        )}
      >
        <RadixDialog.Title className={bare ? 'sr-only' : 'pr-8 text-base font-semibold'}>
          {title}
        </RadixDialog.Title>
        {description && (
          <RadixDialog.Description
            className={bare ? 'sr-only' : 'mt-1 leading-normal text-pretty text-fg-muted'}
          >
            {description}
          </RadixDialog.Description>
        )}
        {bare ? children : children && <div className="mt-4">{children}</div>}
        {!bare && (
          <RadixDialog.Close asChild>
            <IconButton
              label="Close"
              className="absolute top-3.5 right-3.5 pointer-coarse:top-2 pointer-coarse:right-2"
            >
              <X />
            </IconButton>
          </RadixDialog.Close>
        )}
      </RadixDialog.Content>
    </RadixDialog.Portal>
  );
}

export function DialogFooter({ children }: { children: ReactNode }) {
  return <div className="mt-5 flex flex-wrap justify-end gap-2">{children}</div>;
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  tone = 'primary',
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: ReactNode;
  confirmLabel: string;
  tone?: 'primary' | 'danger';
  onConfirm: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={title} description={description} size="sm">
        <DialogFooter>
          <DialogClose asChild>
            <Button>Cancel</Button>
          </DialogClose>
          <Button
            variant={tone}
            onClick={() => {
              onConfirm();
              onOpenChange(false);
            }}
          >
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
