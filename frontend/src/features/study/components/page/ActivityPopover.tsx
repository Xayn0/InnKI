import { cn } from '@/shared/lib/cn';
import { formatMinutes } from '../../model/days';
import type { ActivityPoint } from '../../model/insights';

interface ActivityPopoverProps {
  point: ActivityPoint;
  index: number;
  count: number;
  barHeightPct: number;
}

export function ActivityPopover({ point, index, count, barHeightPct }: ActivityPopoverProps) {
  const ratio = count <= 1 ? 0.5 : (index + 0.5) / count;
  const align = ratio < 0.22 ? 'left' : ratio > 0.78 ? 'right' : 'center';
  const bottomPct = Math.min(100, Math.max(4, barHeightPct));

  const focusValue =
    point.focusSeconds >= 60
      ? formatMinutes(point.focusSeconds / 60)
      : point.focusSeconds > 0
        ? '<1 min'
        : 'No focus';

  const sessionsLabel = `${point.sessionCount} ${point.sessionCount === 1 ? 'session' : 'sessions'}`;

  const breaksValue =
    point.breakCount > 0
      ? `${point.breakSeconds >= 60 ? formatMinutes(point.breakSeconds / 60) : '<1 min'} · ${point.breakCount} ${point.breakCount === 1 ? 'break' : 'breaks'}`
      : 'No breaks';

  return (
    <div
      id="activity-chart-popover"
      role="tooltip"
      data-align={align}
      style={{
        bottom: `calc(${bottomPct}% + 10px)`,
        ...(align === 'center' ? { left: `${ratio * 100}%` } : {}),
      }}
      className={cn(
        'pointer-events-none absolute z-20 w-56 rounded-lg border border-border-strong bg-surface-raised px-3 py-2.5 text-xs shadow-popover',
        align === 'left' && 'left-0',
        align === 'right' && 'right-0',
        align === 'center' && '-translate-x-1/2',
      )}
    >
      <p className="font-semibold text-fg">{point.fullTitle}</p>
      <dl className="mt-2 space-y-1.5">
        <div className="flex items-center justify-between gap-3">
          <dt className="flex items-center gap-1.5 text-fg-muted">
            <span aria-hidden className="size-2 rounded-xs bg-accent" />
            Focus
          </dt>
          <dd className="font-medium text-fg tabular-nums">{focusValue}</dd>
        </div>
        <div className="flex items-baseline justify-between gap-3">
          <dt className="text-fg-muted">Sessions</dt>
          <dd className="text-right tabular-nums">
            <span className="font-medium text-fg">{sessionsLabel}</span>
            {point.bookedCount > 0 && (
              <span className="block text-[11px] text-fg-muted">
                {point.keptCount}/{point.bookedCount} booked kept
              </span>
            )}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-3">
          <dt className="flex items-center gap-1.5 text-fg-muted">
            <span aria-hidden className="size-2 rounded-xs bg-warning" />
            Breaks
          </dt>
          <dd className="font-medium text-fg tabular-nums">{breaksValue}</dd>
        </div>
      </dl>
    </div>
  );
}
