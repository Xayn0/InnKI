/** Renders the toasts. Mount once inside `TooltipProvider`; show toasts with `toast.success(...)`. */
import { createPortal } from 'react-dom';
import { ToastItem } from './ToastItem';
import { useToastStore } from './toastStore';

export function Toaster() {
  const toasts = useToastStore((s) => s.toasts);

  return createPortal(
    <div
      data-toaster
      role="region"
      aria-label="Notifications"
      aria-live="polite"
      // Below the canvas toolbar and the buttons of the sidebar, clear of the controls on every screen.
      className="pointer-events-none fixed inset-x-4 top-[calc(9rem+env(safe-area-inset-top))] z-70 mx-auto flex max-w-md flex-col items-center gap-2"
    >
      {toasts.map((toast) => (
        <ToastItem key={toast.key} toast={toast} />
      ))}
    </div>,
    document.body,
  );
}
