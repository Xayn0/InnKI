import { useMemo, useState } from 'react';
import type { StudyBreak, StudySession } from '@/services/persistence';
import { cn } from '@/shared/lib/cn';
import { formatMinutes } from '../../model/days';
import { dailyActivity, type DailyActivityPoint, type StatsRange } from '../../model/insights';

interface ActivityChartProps {
  sessions: readonly StudySession[];
  breaks: readonly StudyBreak[];
  range: StatsRange;
  now: Date;
}

/** Interactive daily Focus vs. Break bar chart (7 days for '7d', 14 days for '30d'/'all'). */
export function ActivityChart({ sessions, breaks, range, now }: ActivityChartProps) {
  const daysCount = range === '7d' ? 7 : 14;
  const points = useMemo(
    () => dailyActivity(sessions, breaks, daysCount, now),
    [sessions, breaks, daysCount, now],
  );
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const active = points.find((point) => point.key === activeKey) ?? null;

  const maxTotal = Math.max(60, ...points.map((point) => point.focusSeconds + point.breakSeconds));
  const topLabel = formatMinutes(maxTotal / 60);
  const midLabel = formatMinutes(maxTotal / 120);
  const hasAny = points.some((point) => point.focusSeconds > 0 || point.breakSeconds > 0);

  return (
    <section
      aria-labelledby="daily-activity"
      className="rounded-xl border border-border bg-surface-raised p-5 shadow-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 id="daily-activity" className="text-sm font-semibold">
            Daily focus &amp; breaks
          </h2>
          <p className="mt-0.5 text-xs text-fg-muted">
            {active ? describePoint(active) : `Last ${daysCount} days`}
          </p>
        </div>
        <div className="flex items-center gap-3 text-xs text-fg-muted">
          <span className="flex items-center gap-1.5">
            <span aria-hidden className="size-2.5 rounded-xs bg-accent" />
            Focus
          </span>
          <span className="flex items-center gap-1.5">
            <span aria-hidden className="size-2.5 rounded-xs bg-warning" />
            Breaks
          </span>
        </div>
      </div>

      <div className="mt-4 flex gap-3">
        <div
          aria-hidden
          className="flex h-36 w-12 shrink-0 flex-col justify-between pb-6 text-right text-[11px] text-fg-muted tabular-nums"
        >
          <span>{topLabel}</span>
          <span>{midLabel}</span>
          <span>0</span>
        </div>

        <div
          onPointerLeave={() => setActiveKey(null)}
          className="relative grid h-36 min-w-0 flex-1 items-end gap-1.5"
          style={{ gridTemplateColumns: `repeat(${daysCount}, minmax(0, 1fr))` }}
        >
          <span
            aria-hidden
            className="pointer-events-none absolute inset-x-0 top-0 border-t border-border"
          />
          <span
            aria-hidden
            className="pointer-events-none absolute inset-x-0 top-[calc(50%-12px)] border-t border-dashed border-border"
          />
          <span
            aria-hidden
            className="pointer-events-none absolute inset-x-0 bottom-6 border-t border-border"
          />

          {points.map((point, index) => {
            const total = point.focusSeconds + point.breakSeconds;
            const focusH = (point.focusSeconds / maxTotal) * 100;
            const breakH = (point.breakSeconds / maxTotal) * 100;
            const isSelected = point.key === activeKey;
            const isToday = index === points.length - 1;
            const showLabel = daysCount <= 7 || index % 2 === 1 || isToday;

            return (
              <button
                key={point.key}
                type="button"
                aria-label={describePoint(point)}
                onPointerEnter={() => setActiveKey(point.key)}
                onPointerDown={() => setActiveKey(point.key)}
                onFocus={() => setActiveKey(point.key)}
                onBlur={() => setActiveKey(null)}
                className="group flex h-full min-w-0 flex-col items-center justify-end gap-1.5 rounded-sm focus-visible:outline-2 focus-visible:outline-accent"
              >
                <span className="flex h-[calc(100%-24px)] w-full max-w-8 flex-col justify-end gap-px">
                  {total === 0 ? (
                    <span className="h-0.5 w-full rounded-full bg-surface-active" />
                  ) : (
                    <>
                      {point.breakSeconds > 0 && (
                        <span
                          style={{ height: `max(3px, ${breakH}%)` }}
                          className={cn(
                            'w-full rounded-t-sm bg-warning transition-opacity',
                            activeKey !== null && !isSelected && 'opacity-40',
                          )}
                        />
                      )}
                      {point.focusSeconds > 0 && (
                        <span
                          style={{ height: `max(3px, ${focusH}%)` }}
                          className={cn(
                            'w-full bg-accent transition-opacity',
                            point.breakSeconds === 0 ? 'rounded-t-sm' : 'rounded-b-[2px]',
                            activeKey !== null && !isSelected && 'opacity-40',
                          )}
                        />
                      )}
                    </>
                  )}
                </span>
                <span
                  className={cn(
                    'h-4 text-[11px] leading-4 tabular-nums',
                    isToday ? 'font-semibold text-fg' : 'text-fg-muted',
                    !showLabel && 'max-sm:invisible',
                  )}
                >
                  {daysCount <= 7 ? point.label : point.shortDate.split(' ')[0]}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {!hasAny && (
        <p className="mt-2 text-center text-xs text-fg-muted">
          Start a focus timer or take a break to fill this chart.
        </p>
      )}
    </section>
  );
}

function describePoint(point: DailyActivityPoint): string {
  const focus =
    point.focusSeconds >= 60 ? `${formatMinutes(point.focusSeconds / 60)} focus` : 'no focus';
  const breaks =
    point.breakCount > 0
      ? `${formatMinutes(point.breakSeconds / 60)} breaks (${point.breakCount})`
      : 'no breaks';
  return `${point.shortDate}: ${focus}, ${breaks}`;
}
