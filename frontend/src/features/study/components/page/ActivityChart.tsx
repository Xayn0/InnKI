import { useMemo, useState } from 'react';
import type { StudyBreak, StudySession } from '@/services/persistence';
import { cn } from '@/shared/lib/cn';
import { formatMinutes } from '../../model/days';
import {
  activitySeries,
  niceChartCeilingSeconds,
  type ActivityPoint,
  type ActivitySeries,
  type StatsRange,
} from '../../model/insights';
import { ActivityPopover } from './ActivityPopover';

interface ActivityChartProps {
  sessions: readonly StudySession[];
  breaks: readonly StudyBreak[];
  range: StatsRange;
  now: Date;
}

const EMPTY_SUBTITLE: Record<StatsRange, string> = {
  '7d': 'Last 7 days',
  '30d': 'Last 30 days',
  all: 'All time',
};

export function ActivityChart({ sessions, breaks, range, now }: ActivityChartProps) {
  const series = useMemo(
    () => activitySeries(sessions, breaks, range, now),
    [sessions, breaks, range, now],
  );
  const { points } = series;
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const activeIndex =
    activeKey === null ? -1 : points.findIndex((point) => point.key === activeKey);
  const activePoint = activeIndex >= 0 ? (points[activeIndex] ?? null) : null;

  const hasAny = series.totalFocusSeconds > 0 || series.totalBreakSeconds > 0;
  const rawMax = points.reduce(
    (max, point) => Math.max(max, point.focusSeconds + point.breakSeconds),
    0,
  );
  const yMax = niceChartCeilingSeconds(rawMax);
  const topLabel = formatMinutes(yMax / 60);
  const midLabel = formatMinutes(yMax / 120);
  const avgPct =
    series.avgFocusSeconds > 0 ? Math.min(100, (series.avgFocusSeconds / yMax) * 100) : null;
  const hasSubLabels = points.some((point) => point.axisSubLabel !== null);

  return (
    <section
      aria-labelledby="daily-activity"
      className="rounded-xl border border-border bg-surface-raised p-5 shadow-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 id="daily-activity" className="text-sm font-semibold text-fg">
            Daily focus &amp; breaks
          </h2>
          <p className="mt-0.5 text-xs text-fg-muted tabular-nums">
            {formatSubtitle(series, range, hasAny)}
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

      <div className="mt-5 flex gap-3">
        <div
          aria-hidden
          className="flex h-40 min-w-12 shrink-0 flex-col justify-between text-right text-[11px] leading-none whitespace-nowrap text-fg-muted tabular-nums"
        >
          <span>{topLabel}</span>
          <span>{midLabel}</span>
          <span>0</span>
        </div>

        <div className="relative min-w-0 flex-1">
          <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-40">
            <span className="absolute inset-x-0 top-0 border-t border-border" />
            <span className="absolute inset-x-0 top-1/2 border-t border-dashed border-border" />
            <span className="absolute inset-x-0 bottom-0 border-t border-border-strong" />
            {avgPct !== null && (
              <div
                style={{ bottom: `${avgPct}%` }}
                className="absolute inset-x-0 z-10 flex items-center border-t border-dashed border-accent/60"
              >
                <span className="ml-auto -translate-y-1/2 rounded-xs bg-surface-raised px-1 text-[10px] font-medium text-accent">
                  Avg
                </span>
              </div>
            )}
          </div>

          {activePoint !== null && (
            <div className="pointer-events-none absolute inset-x-0 top-0 h-40">
              <ActivityPopover
                point={activePoint}
                index={activeIndex}
                count={points.length}
                barHeightPct={((activePoint.focusSeconds + activePoint.breakSeconds) / yMax) * 100}
              />
            </div>
          )}

          <div
            onPointerLeave={(event) => {
              if (event.pointerType !== 'touch') setActiveKey(null);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Escape') setActiveKey(null);
            }}
            className={cn(
              'grid items-end',
              points.length <= 7
                ? 'gap-2.5 sm:gap-3'
                : points.length <= 16
                  ? 'gap-1.5'
                  : 'gap-0.5 sm:gap-1',
            )}
            style={{ gridTemplateColumns: `repeat(${points.length}, minmax(0, 1fr))` }}
          >
            {points.map((point, index) => {
              const total = point.focusSeconds + point.breakSeconds;
              const focusH = (point.focusSeconds / yMax) * 100;
              const breakH = (point.breakSeconds / yMax) * 100;
              const isSelected = activePoint?.key === point.key;
              const isDimmed = activePoint !== null && !isSelected;

              return (
                <button
                  key={point.key}
                  type="button"
                  aria-label={describePoint(point)}
                  aria-describedby={isSelected ? 'activity-chart-popover' : undefined}
                  onPointerEnter={(event) => {
                    if (event.pointerType !== 'touch') setActiveKey(point.key);
                  }}
                  onPointerDown={() => setActiveKey(point.key)}
                  onClick={() => setActiveKey(point.key)}
                  onFocus={() => setActiveKey(point.key)}
                  onBlur={() => setActiveKey(null)}
                  className="group relative flex min-w-0 flex-col items-center rounded-sm focus-visible:outline-2 focus-visible:outline-accent"
                >
                  <span className="relative flex h-40 w-full flex-col items-center justify-end">
                    <span
                      aria-hidden
                      className={cn(
                        'pointer-events-none absolute -inset-x-0.5 inset-y-0 rounded-md transition-colors',
                        isSelected ? 'bg-surface-hover' : 'bg-transparent',
                      )}
                    />
                    <span
                      className={cn(
                        'relative z-10 flex h-full w-full flex-col justify-end gap-px',
                        points.length <= 7
                          ? 'max-w-9'
                          : points.length <= 16
                            ? 'max-w-7'
                            : 'max-w-3.5',
                      )}
                    >
                      {total === 0 ? (
                        <span
                          className={cn(
                            'h-0.5 w-full rounded-full transition-colors',
                            isSelected ? 'bg-border-strong' : 'bg-surface-active',
                          )}
                        />
                      ) : (
                        <>
                          {point.breakSeconds > 0 && (
                            <span
                              style={{ height: `max(3px, ${breakH}%)` }}
                              className={cn(
                                'w-full rounded-t-[4px] bg-warning transition-opacity duration-150',
                                point.focusSeconds === 0 && 'rounded-b-[2px]',
                                isDimmed && 'opacity-35',
                              )}
                            />
                          )}
                          {point.focusSeconds > 0 && (
                            <span
                              style={{ height: `max(3px, ${focusH}%)` }}
                              className={cn(
                                'w-full rounded-b-[2px] bg-accent transition-opacity duration-150',
                                point.breakSeconds === 0 ? 'rounded-t-[4px]' : 'rounded-t-[1px]',
                                isDimmed && 'opacity-35',
                              )}
                            />
                          )}
                        </>
                      )}
                    </span>
                  </span>

                  {hasSubLabels ? (
                    <span className="mt-2 flex h-8 w-full flex-col items-center justify-start leading-tight">
                      <span
                        className={cn(
                          'text-[11px] whitespace-nowrap',
                          point.isCurrent ? 'font-semibold text-fg' : 'text-fg-muted',
                        )}
                      >
                        {point.axisLabel}
                      </span>
                      <span
                        className={cn(
                          'mt-0.5 text-[10px] whitespace-nowrap tabular-nums',
                          point.isCurrent ? 'font-semibold text-accent' : 'text-fg-subtle',
                        )}
                      >
                        {point.axisSubLabel}
                      </span>
                    </span>
                  ) : (
                    <span className="relative mt-2 block h-4 w-full">
                      {point.showTick && (
                        <span
                          className={cn(
                            'absolute top-0 text-[11px] leading-4 whitespace-nowrap tabular-nums',
                            index === 0
                              ? 'left-0'
                              : index === points.length - 1
                                ? 'right-0'
                                : 'left-1/2 -translate-x-1/2',
                            point.isCurrent ? 'font-semibold text-fg' : 'text-fg-muted',
                          )}
                        >
                          {point.axisLabel}
                        </span>
                      )}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {!hasAny && (
        <p className="mt-3 text-center text-xs text-fg-muted">
          Start a focus timer or take a break to fill this chart.
        </p>
      )}
    </section>
  );
}

function formatSubtitle(series: ActivitySeries, range: StatsRange, hasAny: boolean): string {
  if (!hasAny) return EMPTY_SUBTITLE[range];
  if (series.totalFocusSeconds < 60) {
    const breakText =
      series.totalBreakSeconds >= 60 ? formatMinutes(series.totalBreakSeconds / 60) : '<1 min';
    return `No focus · ${breakText} breaks`;
  }
  const avgText =
    series.avgFocusSeconds >= 30 ? formatMinutes(series.avgFocusSeconds / 60) : '<1 min';
  return `Total ${formatMinutes(series.totalFocusSeconds / 60)} · Avg ${avgText}/${series.unit}`;
}

function describePoint(point: ActivityPoint): string {
  const focus =
    point.focusSeconds >= 60
      ? `${formatMinutes(point.focusSeconds / 60)} focus`
      : point.focusSeconds > 0
        ? '<1 min focus'
        : 'no focus';
  const sessions = `${point.sessionCount} ${point.sessionCount === 1 ? 'session' : 'sessions'}`;
  const breaks =
    point.breakCount > 0
      ? `${point.breakSeconds >= 60 ? formatMinutes(point.breakSeconds / 60) : '<1 min'} breaks (${point.breakCount})`
      : 'no breaks';
  return `${point.fullTitle}: ${focus}, ${sessions}, ${breaks}`;
}
