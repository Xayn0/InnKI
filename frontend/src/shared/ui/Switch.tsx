import type { ComponentProps } from 'react';
import { cn } from '@/shared/lib/cn';

interface SwitchProps extends Omit<
  ComponentProps<'button'>,
  'onChange' | 'onClick' | 'children' | 'type'
> {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}

/** On/off setting that applies immediately. Name it with a wrapping `<label>` or `aria-label`. */
export function Switch({ checked, onCheckedChange, className, ...props }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onCheckedChange(!checked)}
      className={cn(
        'relative inline-flex h-5 w-8.5 shrink-0 touch-manipulation items-center rounded-full p-0.5 transition-colors duration-150 disabled:pointer-events-none disabled:opacity-50',
        // The track stays small on touch; the invisible area around it reaches 40 px.
        'pointer-coarse:before:absolute pointer-coarse:before:-inset-x-1 pointer-coarse:before:-inset-y-2.5',
        checked ? 'bg-accent hover:bg-accent-hover' : 'bg-fg-subtle hover:bg-fg-muted',
        className,
      )}
      {...props}
    >
      <span
        className={cn(
          'size-4 rounded-full bg-white shadow-sm transition-transform duration-150 ease-out motion-reduce:transition-none',
          checked && 'translate-x-3.5',
        )}
      />
    </button>
  );
}
