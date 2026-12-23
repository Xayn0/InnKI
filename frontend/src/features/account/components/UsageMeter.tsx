import { cn } from '@/shared/lib/cn';

interface UsageMeterProps {
  label: string;
  used: number;
  /** Null for unlimited. */
  limit: number | null;
  format: (amount: number) => string;
}

/** How much of an allowance is used, in words and as a bar. */
export function UsageMeter({ label, used, limit, format }: UsageMeterProps) {
  const isUsedUp = limit !== null && used >= limit;
  const summary =
    limit === null ? `${format(used)}, no limit` : `${format(used)} of ${format(limit)}`;
  return (
    <div>
      <div className="flex justify-between gap-4">
        <span>{label}</span>
        <span
          className={cn('tabular-nums', isUsedUp ? 'font-medium text-danger' : 'text-fg-muted')}
        >
          {summary}
        </span>
      </div>
      {limit !== null && (
        <div
          role="meter"
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={limit}
          aria-valuenow={Math.min(used, limit)}
          aria-valuetext={summary}
          className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-active"
        >
          <div
            className={cn('h-full rounded-full', isUsedUp ? 'bg-danger' : 'bg-accent')}
            style={{ width: `${isUsedUp ? 100 : (used / limit) * 100}%` }}
          />
        </div>
      )}
    </div>
  );
}
