import type { ComponentProps } from 'react';
import { cn } from '@/shared/lib/cn';
import { Spinner } from './Spinner';

const VARIANTS = {
  primary: 'bg-accent text-accent-fg hover:bg-accent-hover',
  secondary:
    'border border-border-strong bg-surface-raised text-fg hover:bg-surface-hover active:bg-surface-active',
  ghost: 'text-fg hover:bg-surface-hover active:bg-surface-active',
  danger: 'bg-danger text-danger-fg hover:bg-danger-hover',
  /** Accepts something that the assistant has made. */
  ai: 'bg-ai text-ai-fg hover:opacity-90',
};

const SIZES = {
  sm: 'h-7 px-2 text-xs',
  md: 'h-8 px-3 text-sm',
};

export interface ButtonProps extends ComponentProps<'button'> {
  variant?: keyof typeof VARIANTS;
  size?: keyof typeof SIZES;
  /** Shows a spinner in place of the label, keeps the width and blocks clicks. */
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
        'pressable relative inline-flex shrink-0 items-center justify-center rounded-md font-medium whitespace-nowrap',
        'disabled:pointer-events-none',
        !loading && 'disabled:opacity-50',
        VARIANTS[variant],
        SIZES[size],
        'pointer-coarse:h-10 pointer-coarse:px-4 pointer-coarse:text-sm',
        className,
      )}
      {...props}
    >
      <span
        className={cn('inline-flex items-center gap-1.5 [&_svg]:size-4', loading && 'opacity-0')}
      >
        {children}
      </span>
      {loading && <Spinner className="absolute" />}
    </button>
  );
}
