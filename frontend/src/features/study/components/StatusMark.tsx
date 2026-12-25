import { cn } from '@/shared/lib/cn';
import type { DayStatus, SessionStatus } from '../model/sessions';

interface StatusMarkProps {
  status: SessionStatus | DayStatus;
  className?: string;
}

/**
 * The little box of the tracker, the same everywhere: green when it was done, half green for a part, a
 * red dot when it was missed, gray when nothing was booked and an empty box for what lies ahead. The
 * shapes differ as well, for those who cannot tell green from red. Decorative: say the status in words.
 */
export function StatusMark({ status, className }: StatusMarkProps) {
  return (
    <span
      aria-hidden
      data-status={status}
      className={cn(
        'flex size-3.5 shrink-0 items-center justify-center rounded-[4px]',
        status === 'done' && 'bg-studied',
        status === 'partly' &&
          'bg-[linear-gradient(to_top,var(--studied)_50%,var(--studied-soft)_50%)]',
        status === 'missed' && 'bg-danger-soft',
        status === 'none' && 'bg-surface-active',
        (status === 'ahead' || status === 'upcoming') && 'border-[1.5px] border-border-strong',
        status === 'running' && 'border-[1.5px] border-accent',
        className,
      )}
    >
      {status === 'missed' && <span className="size-1.5 rounded-full bg-danger" />}
    </span>
  );
}
