/** Renders the toasts. Mount once inside `TooltipProvider`; show toasts with `toast.success(...)`. */
import { createPortal } from 'react-dom';
import { cn } from '@/shared/lib/cn';
import { ToastItem } from './ToastItem';
import { useToastStore } from './toastStore';

interface ToasterProps {
  /** Overrides the position, e.g. to clear a toolbar at the bottom of the screen. */
  className?: string;
}

export function Toaster({ className }: ToasterProps) {
  const toasts = useToastStore((s) => s.toasts);

  return createPortal(
    <div
      data-toaster
      role="region"
      aria-label="Notifications"
      aria-live="polite"
      className={cn(
        'pointer-events-none fixed inset-x-4 bottom-[calc(1rem+env(safe-area-inset-bottom))] z-70 mx-auto flex max-w-md flex-col items-center gap-2',
        className,
      )}
    >
      {toasts.map((toast) => (
        <ToastItem key={toast.key} toast={toast} />
      ))}
    </div>,
    document.body,
  );
}
