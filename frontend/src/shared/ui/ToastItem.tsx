import { CircleAlert, CircleCheck, Info, X } from 'lucide-react';
import { useCallback, useState } from 'react';
import { cn } from '@/shared/lib/cn';
import { Button } from './Button';
import { IconButton } from './IconButton';
import { toast as toastApi, type Toast } from './toastStore';
import { useCountdown } from './useCountdown';

const ICONS = {
  success: <CircleCheck className="text-success" />,
  error: <CircleAlert className="text-danger" />,
  info: <Info className="text-fg-muted" />,
};

export function ToastItem({ toast }: { toast: Toast }) {
  const { id, tone, message, description, action, duration, closing } = toast;
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const close = useCallback(() => toastApi.dismiss(id), [id]);
  useCountdown(duration, hovered || focused || closing, close);

  const runAction = () => {
    // First, because the action may show a new toast under the same id.
    close();
    action?.onClick();
  };

  return (
    <div
      role={tone === 'error' ? 'alert' : undefined}
      // Mouse only: touch has no hover, so a tap would pause the countdown until the next tap.
      onPointerEnter={(event) => setHovered(event.pointerType === 'mouse')}
      onPointerLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      className={cn(
        'pointer-events-auto flex max-w-full items-center gap-2 rounded-lg bg-surface-raised py-1.5 pr-1.5 pl-3 text-sm text-fg shadow-popover',
        // Transitions rather than keyframes: a toast dismissed while entering reverses smoothly.
        'transition-[opacity,translate] duration-200 ease-out starting:-translate-y-2 starting:opacity-0 motion-reduce:starting:translate-y-0',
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
        <Button size="sm" onClick={runAction}>
          {action.label}
        </Button>
      )}
      <IconButton label="Dismiss" size="sm" onClick={close}>
        <X />
      </IconButton>
    </div>
  );
}
