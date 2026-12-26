import { Coffee } from 'lucide-react';
import { useMemo } from 'react';
import type { StudyBreak, StudyBreakKind } from '@/services/persistence';
import { cn } from '@/shared/lib/cn';
import { formatClock, formatDay, formatMinutes, formatTime } from '../../model/days';
import { breakStats, type StatsRange } from '../../model/insights';

const KIND_LABEL: Record<StudyBreakKind, string> = {
  planned: 'Planned',
  'mid-session': 'Mid-session',
  standalone: 'Standalone',
};

interface BreaksCardProps {
  breaks: readonly StudyBreak[];
  range: StatsRange;
  now: Date;
}

/** Shows break totals, breakdown by kind, on-target rate, and recent break history. */
export function BreaksCard({ breaks, range, now }: BreaksCardProps) {
  const stats = useMemo(() => breakStats(breaks, range, now), [breaks, range, now]);
  const onTargetPct =
    stats.targetTotalCount > 0
      ? Math.round((stats.onTargetCount / stats.targetTotalCount) * 100)
      : null;

  return (
    <section
      aria-labelledby="breaks-tracker"
      className="flex flex-col rounded-xl border border-border bg-surface-raised p-5 shadow-xs"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="breaks-tracker" className="text-sm font-semibold">
            Breaks tracker
          </h2>
          <p className="mt-0.5 text-xs text-fg-muted">
            {stats.count === 0
              ? 'Use Take a break inside the timer menu to track rests.'
              : `${formatMinutes(stats.totalSeconds / 60)} across ${stats.count} ${stats.count === 1 ? 'break' : 'breaks'}${onTargetPct !== null ? ` · ${onTargetPct}% on target` : ''}`}
          </p>
        </div>
        <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-warning-soft text-warning">
          <Coffee aria-hidden className="size-4" />
        </span>
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        <Pill label="Planned" count={stats.plannedCount} />
        <Pill label="Mid-session" count={stats.midSessionCount} />
        <Pill label="Standalone" count={stats.standaloneCount} />
      </div>

      {stats.recent.length > 0 ? (
        <ul className="mt-4 divide-y divide-border border-t border-border">
          {stats.recent.map((item) => {
            const over =
              item.targetSeconds !== null ? item.durationSeconds - item.targetSeconds : null;
            const isOver = over !== null && over > 0;
            return (
              <li key={item.id} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                <div className="min-w-0">
                  <span className="font-medium text-fg">{KIND_LABEL[item.kind]}</span>
                  <span className="ml-2 text-fg-muted">
                    {formatDay(new Date(item.startsAt), now)}, {formatTime(item.startsAt)}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-2 tabular-nums">
                  <span className="font-medium text-fg">
                    {formatClock(Math.round(item.durationSeconds))}
                  </span>
                  {item.targetSeconds !== null && (
                    <span
                      className={cn(
                        'rounded-full px-1.5 py-0.5 text-[11px] font-medium',
                        isOver ? 'bg-warning-soft text-warning' : 'bg-studied-soft text-studied',
                      )}
                    >
                      {isOver ? `+${formatClock(Math.round(over))} over` : 'On target'}
                    </span>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mt-4 rounded-lg bg-surface-hover px-3 py-4 text-center text-xs text-fg-muted">
          Your break history and half-interval pacing will appear here once you log a break.
        </p>
      )}
    </section>
  );
}

function Pill({ label, count }: { label: string; count: number }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-surface-hover px-2.5 py-1 text-xs">
      <span className="text-fg-muted">{label}</span>
      <span className="font-semibold text-fg tabular-nums">{count}</span>
    </span>
  );
}
