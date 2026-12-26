import { CheckCircle2, Clock, Coffee, Flame } from 'lucide-react';
import { formatMinutes } from '../../model/days';
import type { StatsRange, SummaryMetrics } from '../../model/insights';

const RANGE_LABEL: Record<StatsRange, string> = {
  '7d': 'Last 7 days',
  '30d': 'Last 30 days',
  all: 'All time',
};

interface StatsCardsProps {
  metrics: SummaryMetrics;
  range: StatsRange;
}

/** Four compact KPI summary cards at the top of the Statistics dashboard. */
export function StatsCards({ metrics, range }: StatsCardsProps) {
  const focusPct = metrics.focusShare !== null ? Math.round(metrics.focusShare * 100) : null;
  const breakPct = focusPct !== null ? 100 - focusPct : null;
  const keptPct =
    metrics.bookedTotal > 0 ? Math.round((metrics.bookedKept / metrics.bookedTotal) * 100) : null;

  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <div className="rounded-xl border border-border bg-surface-raised p-4 shadow-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-fg-muted">Focus time</span>
          <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
            <Clock aria-hidden className="size-4" />
          </span>
        </div>
        <p className="mt-2.5 text-2xl font-semibold tracking-tight tabular-nums">
          {formatMinutes(metrics.focusSeconds / 60)}
        </p>
        <p className="mt-1 text-xs text-fg-muted">
          {metrics.sessionCount === 1 ? '1 session' : `${metrics.sessionCount} sessions`} ·{' '}
          {RANGE_LABEL[range]}
        </p>
      </div>

      <div className="rounded-xl border border-border bg-surface-raised p-4 shadow-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-fg-muted">Break time</span>
          <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-warning-soft text-warning">
            <Coffee aria-hidden className="size-4" />
          </span>
        </div>
        <p className="mt-2.5 text-2xl font-semibold tracking-tight tabular-nums">
          {formatMinutes(metrics.breakSeconds / 60)}
        </p>
        <p className="mt-1 text-xs text-fg-muted">
          {metrics.breakCount === 0
            ? 'No breaks logged yet'
            : `${metrics.breakCount} ${metrics.breakCount === 1 ? 'break' : 'breaks'} · avg ${formatMinutes(metrics.avgBreakSeconds / 60)}`}
        </p>
      </div>

      <div className="rounded-xl border border-border bg-surface-raised p-4 shadow-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-fg-muted">Focus ratio</span>
          <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-studied-soft text-studied">
            <Flame aria-hidden className="size-4" />
          </span>
        </div>
        <p className="mt-2.5 text-2xl font-semibold tracking-tight tabular-nums">
          {focusPct !== null ? `${focusPct}%` : '—'}
        </p>
        {focusPct !== null && breakPct !== null ? (
          <div className="mt-1.5 space-y-1">
            <div aria-hidden className="flex h-1.5 overflow-hidden rounded-full bg-surface-active">
              <span style={{ width: `${focusPct}%` }} className="h-full bg-accent" />
              <span style={{ width: `${breakPct}%` }} className="h-full bg-warning" />
            </div>
            <p className="text-xs text-fg-muted tabular-nums">
              {metrics.currentStreakDays > 0
                ? `${metrics.currentStreakDays}d streak · best ${metrics.bestStreakDays}d`
                : `${breakPct}% breaks`}
            </p>
          </div>
        ) : (
          <p className="mt-1 text-xs text-fg-muted">
            {metrics.currentStreakDays > 0
              ? `${metrics.currentStreakDays}d streak`
              : 'Start a timer to track'}
          </p>
        )}
      </div>

      <div className="rounded-xl border border-border bg-surface-raised p-4 shadow-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-fg-muted">Follow-through</span>
          <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-surface-active text-fg-muted">
            <CheckCircle2 aria-hidden className="size-4" />
          </span>
        </div>
        <p className="mt-2.5 text-2xl font-semibold tracking-tight tabular-nums">
          {keptPct !== null ? `${keptPct}%` : '—'}
        </p>
        <p className="mt-1 text-xs text-fg-muted tabular-nums">
          {metrics.bookedTotal > 0
            ? `${metrics.bookedKept} of ${metrics.bookedTotal} booked kept`
            : 'No booked sessions over'}
        </p>
      </div>
    </div>
  );
}
