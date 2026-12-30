import { CircleAlert, CircleCheck, Info, X } from 'lucide-react';
import { useCallback, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/shared/lib/cn';
import { Button, IconButton } from './controls';
import { toast as toastApi, type Toast, useToastStore } from './toastStore';

const ICONS = {
  success: <CircleCheck className="text-success" />,
  error: <CircleAlert className="text-danger" />,
  info: <Info className="text-fg-muted" />,
};

export function Toaster() {
  const toasts = useToastStore((s) => s.toasts);
  return createPortal(
    <div
      data-toaster
      role="region"
      aria-label="Notifications"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-4 top-[calc(9rem+env(safe-area-inset-top))] z-70 mx-auto flex max-w-md flex-col items-center gap-2"
    >
      {toasts.map((toast) => (
        <ToastItem key={toast.key} toast={toast} />
      ))}
    </div>,
    document.body,
  );
}

export function ToastItem({ toast }: { toast: Toast }) {
  const { id, tone, message, description, action, duration, closing } = toast;
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const close = useCallback(() => toastApi.dismiss(id), [id]);
  const countdownRef = useCountdownRef(duration, hovered || focused || closing, close);

  return (
    <div
      ref={countdownRef}
      role={tone === 'error' ? 'alert' : undefined}
      onPointerEnter={(event) => setHovered(event.pointerType === 'mouse')}
      onPointerLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      className={cn(
        'pointer-events-auto flex max-w-full items-center gap-2 rounded-lg bg-surface-raised py-1.5 pr-1.5 pl-3 text-sm text-fg shadow-popover transition-[opacity,translate] duration-200 ease-out starting:-translate-y-2 starting:opacity-0 motion-reduce:starting:translate-y-0',
        closing && '-translate-y-1 opacity-0 duration-150 motion-reduce:translate-y-0',
      )}
    >
      <span aria-hidden className="shrink-0 [&_svg]:size-4.5">
        {ICONS[tone]}
      </span>
      <div className="min-w-0 flex-1 py-1 pr-1">
        <p className="font-medium text-pretty">{message}</p>
        {description && <p className="text-pretty text-fg-muted">{description}</p>}
      </div>
      {action && (
        <Button
          size="sm"
          onClick={() => {
            close();
            action.onClick();
          }}
        >
          {action.label}
        </Button>
      )}
      <IconButton label="Dismiss" size="sm" onClick={close}>
        <X />
      </IconButton>
    </div>
  );
}

function useCountdownRef(duration: number, paused: boolean, onDone: () => void) {
  const remaining = useRef(duration);
  return useCallback(
    (node: HTMLDivElement | null) => {
      if (!node || paused || remaining.current === Infinity) return;
      const startedAt = Date.now();
      const timer = setTimeout(onDone, remaining.current);
      return () => {
        clearTimeout(timer);
        remaining.current -= Date.now() - startedAt;
      };
    },
    [paused, onDone],
  );
}
