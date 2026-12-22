/** Picks one of two to four short options, shown side by side. Behaves as a radio group. */
import type { KeyboardEvent, ReactNode } from 'react';
import { cn } from '@/shared/lib/cn';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  icon?: ReactNode;
}

interface SegmentedControlProps<T extends string> {
  /** Accessible name of the group. */
  label: string;
  options: readonly SegmentedOption<T>[];
  value: T;
  onValueChange: (value: T) => void;
  /** Shows icons only; labels stay available to screen readers and as native tooltips. */
  iconOnly?: boolean;
  className?: string;
}

export function SegmentedControl<T extends string>({
  label,
  options,
  value,
  onValueChange,
  iconOnly = false,
  className,
}: SegmentedControlProps<T>) {
  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const current = options.findIndex((option) => option.value === value);
    const next = nextIndex(event.key, current, options.length);
    if (next === null) return;
    const option = options[next];
    if (!option) return;

    event.preventDefault();
    onValueChange(option.value);
    event.currentTarget.querySelectorAll<HTMLElement>('[role=radio]')[next]?.focus();
  };

  return (
    <div
      role="radiogroup"
      aria-label={label}
      onKeyDown={handleKeyDown}
      className={cn('inline-flex rounded-md bg-surface-active p-0.5', className)}
    >
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={iconOnly ? option.label : undefined}
            title={iconOnly ? option.label : undefined}
            // Roving tabindex: Tab reaches the group once, arrow keys move inside it.
            tabIndex={selected ? 0 : -1}
            onClick={() => onValueChange(option.value)}
            className={cn(
              'pressable inline-flex h-6.5 flex-1 items-center justify-center gap-1.5 rounded-sm px-2.5 text-xs font-medium whitespace-nowrap [&_svg]:size-4 [&_svg]:shrink-0',
              'pointer-coarse:h-10 pointer-coarse:min-w-10 pointer-coarse:text-sm',
              selected
                ? 'bg-surface-raised text-fg shadow-xs dark:bg-surface-active'
                : 'text-fg-muted hover:text-fg',
            )}
          >
            {option.icon}
            {!iconOnly && option.label}
          </button>
        );
      })}
    </div>
  );
}

/** Index an arrow, Home or End key moves to (wrapping), or null for any other key. */
function nextIndex(key: string, current: number, count: number): number | null {
  switch (key) {
    case 'ArrowRight':
    case 'ArrowDown':
      return (current + 1) % count;
    case 'ArrowLeft':
    case 'ArrowUp':
      return (current - 1 + count) % count;
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return null;
  }
}
