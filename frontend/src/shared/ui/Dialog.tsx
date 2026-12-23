/**
 * Modal dialog. Sits above the vertical center so the on-screen keyboard rarely covers it.
 * Prefer inline UI or a `Popover` unless the task needs the user's full attention.
 */
import * as RadixDialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/shared/lib/cn';
import { IconButton } from './IconButton';
import { keepOpenForToasts } from './keepOpenForToasts';

const SIZES = {
  sm: 'max-w-sm',
  md: 'max-w-lg',
  lg: 'max-w-2xl',
};

export const Dialog = RadixDialog.Root;
export const DialogClose = RadixDialog.Close;

interface DialogContentProps {
  title: string;
  description?: ReactNode;
  size?: keyof typeof SIZES;
  /** Removes header and padding, e.g. for a command palette. The title is still announced. */
  bare?: boolean;
  /** Call `event.preventDefault()` to focus something else than the first control. */
  onOpenAutoFocus?: (event: Event) => void;
  /** Call `event.preventDefault()` to keep focus from returning to where it was before. */
  onCloseAutoFocus?: (event: Event) => void;
  className?: string;
  children?: ReactNode;
}

export function DialogContent({
  title,
  description,
  size = 'md',
  bare = false,
  onOpenAutoFocus,
  onCloseAutoFocus,
  className,
  children,
}: DialogContentProps) {
  return (
    <RadixDialog.Portal>
      <RadixDialog.Overlay className="fixed inset-0 z-50 bg-scrim data-[state=closed]:animate-fade-out data-[state=open]:animate-fade-in" />
      <RadixDialog.Content
        // Radix warns about a missing description unless the attribute is explicitly unset.
        {...(description ? {} : { 'aria-describedby': undefined })}
        onInteractOutside={keepOpenForToasts}
        onOpenAutoFocus={onOpenAutoFocus}
        onCloseAutoFocus={onCloseAutoFocus}
        className={cn(
          'fixed top-[14dvh] left-1/2 z-50 max-h-[78dvh] w-[calc(100vw-2rem)] -translate-x-1/2 overflow-y-auto overscroll-contain rounded-lg bg-surface-raised text-sm text-fg shadow-popover outline-none',
          'data-[state=closed]:animate-fade-out data-[state=open]:animate-pop-in',
          SIZES[size],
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
        {/* Last in the DOM so that opening the dialog focuses its content first. */}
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

/** Right-aligned action row at the end of a dialog. Put the primary action last. */
export function DialogFooter({ children }: { children: ReactNode }) {
  return <div className="mt-5 flex flex-wrap justify-end gap-2">{children}</div>;
}
