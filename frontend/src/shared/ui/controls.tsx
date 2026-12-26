import type { ComponentProps, KeyboardEvent, ReactNode } from 'react';
import { cn } from '@/shared/lib/cn';
import { Tooltip } from './overlays';

export function Spinner({ label, className }: { label?: string; className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      strokeWidth="2"
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={cn(
        'size-4 shrink-0 animate-spin stroke-current [animation-duration:700ms] motion-reduce:animate-pulse',
        className,
      )}
    >
      <circle cx="8" cy="8" r="6.5" className="opacity-20" />
      <path d="M8 1.5A6.5 6.5 0 0 1 14.5 8" strokeLinecap="round" />
    </svg>
  );
}

const BUTTON_VARIANTS = {
  primary: 'bg-accent text-accent-fg hover:bg-accent-hover',
  secondary:
    'border border-border-strong bg-surface-raised text-fg hover:bg-surface-hover active:bg-surface-active',
  ghost: 'text-fg hover:bg-surface-hover active:bg-surface-active',
  danger: 'bg-danger text-danger-fg hover:bg-danger-hover',
};

const BUTTON_SIZES = { sm: 'h-7 px-2 text-xs', md: 'h-8 px-3 text-sm' };

export interface ButtonProps extends ComponentProps<'button'> {
  variant?: keyof typeof BUTTON_VARIANTS;
  size?: keyof typeof BUTTON_SIZES;
  loading?: boolean;
}

export function Button({
  variant = 'secondary',
  size = 'md',
  loading = false,
  disabled,
  type = 'button',
  className,
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(
        'pressable relative inline-flex shrink-0 items-center justify-center rounded-md font-medium whitespace-nowrap disabled:pointer-events-none',
        !loading && 'disabled:opacity-50',
        BUTTON_VARIANTS[variant],
        BUTTON_SIZES[size],
        'pointer-coarse:h-10 pointer-coarse:px-4 pointer-coarse:text-sm',
        className,
      )}
      {...props}
    >
      <span
        className={cn(
          'inline-flex min-w-0 max-w-full items-center gap-1.5 [&_svg]:size-4',
          loading && 'opacity-0',
        )}
      >
        {children}
      </span>
      {loading && <Spinner className="absolute" />}
    </button>
  );
}

const ICON_SIZES = { sm: 'size-7', md: 'size-8' };

export interface IconButtonProps extends Omit<ComponentProps<'button'>, 'aria-label'> {
  label: string;
  shortcut?: string;
  tooltipSide?: ComponentProps<typeof Tooltip>['side'];
  size?: keyof typeof ICON_SIZES;
  active?: boolean;
}

export function IconButton({
  label,
  shortcut,
  tooltipSide,
  size = 'md',
  active,
  type = 'button',
  className,
  children,
  ...props
}: IconButtonProps) {
  return (
    <Tooltip content={label} shortcut={shortcut} side={tooltipSide}>
      <button
        type={type}
        aria-label={label}
        aria-pressed={active}
        className={cn(
          'pressable inline-flex shrink-0 items-center justify-center rounded-md [&_svg]:size-4.5 disabled:pointer-events-none disabled:opacity-40',
          active
            ? 'bg-accent-soft text-accent'
            : 'text-fg-muted hover:bg-surface-hover hover:text-fg active:bg-surface-active data-[state=open]:bg-surface-active data-[state=open]:text-fg',
          ICON_SIZES[size],
          'pointer-coarse:size-10 pointer-coarse:[&_svg]:size-5',
          className,
        )}
        {...props}
      >
        {children}
      </button>
    </Tooltip>
  );
}

interface SwitchProps extends Omit<
  ComponentProps<'button'>,
  'onChange' | 'onClick' | 'children' | 'type'
> {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}

export function Switch({ checked, onCheckedChange, className, ...props }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onCheckedChange(!checked)}
      className={cn(
        'relative inline-flex h-5 w-8.5 shrink-0 touch-manipulation items-center rounded-full p-0.5 transition-colors duration-150 disabled:pointer-events-none disabled:opacity-50 pointer-coarse:before:absolute pointer-coarse:before:-inset-x-1 pointer-coarse:before:-inset-y-2.5',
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

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  icon?: ReactNode;
}

interface SegmentedControlProps<T extends string> {
  label: string;
  options: readonly SegmentedOption<T>[];
  value: T;
  onValueChange: (value: T) => void;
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
    const option = next === null ? undefined : options[next];
    if (next === null || !option) return;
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
            tabIndex={selected ? 0 : -1}
            onClick={() => onValueChange(option.value)}
            className={cn(
              'pressable inline-flex h-6.5 flex-1 items-center justify-center gap-1.5 rounded-sm px-2.5 text-xs font-medium whitespace-nowrap [&_svg]:size-4 [&_svg]:shrink-0 pointer-coarse:h-10 pointer-coarse:min-w-10 pointer-coarse:text-sm',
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

function nextIndex(key: string, current: number, count: number): number | null {
  if (key === 'ArrowRight' || key === 'ArrowDown') return (current + 1) % count;
  if (key === 'ArrowLeft' || key === 'ArrowUp') return (current - 1 + count) % count;
  if (key === 'Home') return 0;
  return key === 'End' ? count - 1 : null;
}
