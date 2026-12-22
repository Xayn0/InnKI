import { cn } from '@/shared/lib/cn';

interface SpinnerProps {
  /** Announced to screen readers. Omit it when visible text already says what is loading. */
  label?: string;
  className?: string;
}

export function Spinner({ label, className }: SpinnerProps) {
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
