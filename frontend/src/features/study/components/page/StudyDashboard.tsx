import { ChartNoAxesColumn, ChevronDown, ChevronUp, Sparkles } from 'lucide-react';
import { useCallback, useMemo, useRef, useState } from 'react';
import { Button, EmptyState, SegmentedControl, Spinner } from '@/shared/ui';
import { useNow } from '../../hooks/useNow';
import { formatMinutes } from '../../model/days';
import { summaryMetrics, weekHours, type StatsRange, type WeekHours } from '../../model/insights';
import { summarizeDays } from '../../model/sessions';
import { loadStudy } from '../../state/studyClock';
import { openStudyDialog } from '../../state/studyDialogStore';
import { useStudyReportStore } from '../../state/studyReportStore';
import { useStudyStore } from '../../state/studyStore';
import { ActivityChart } from './ActivityChart';
import { BreaksCard } from './BreaksCard';
import { DayTracker } from './DayTracker';
import { NotebookTimes } from './NotebookTimes';
import { StatsCards } from './StatsCards';
import { StudySchedule } from './StudySchedule';
import { TimesOfDay } from './TimesOfDay';

const RANGES: ReadonlyArray<{ value: StatsRange; label: string }> = [
  { value: '7d', label: '7d' },
  { value: '30d', label: '30d' },
  { value: 'all', label: 'All' },
];

interface StudyDashboardProps {
  isStatsExpanded: boolean;
  onToggleStats: (expanded: boolean) => void;
  scrollTrigger: number;
}

export function StudyDashboard({
  isStatsExpanded,
  onToggleStats,
  scrollTrigger,
}: StudyDashboardProps) {
  const now = useNow();
  const [range, setRange] = useState<StatsRange>('30d');
  const { status, sessions, breaks } = useStudyStore();
  const isGeneratingReview = useStudyReportStore((state) => state.generating);
  const reportCount = useStudyReportStore((state) => state.reports.length);
  const lastScrolledRef = useRef(0);
  const days = useMemo(() => summarizeDays(sessions, now.getTime()), [sessions, now]);
  const metrics = useMemo(
    () => summaryMetrics(sessions, breaks, range, now),
    [sessions, breaks, range, now],
  );

  const statsRef = useCallback(
    (node: HTMLElement | null) => {
      if (!node || scrollTrigger <= lastScrolledRef.current) return;
      lastScrolledRef.current = scrollTrigger;
      node.scrollIntoView({ behavior: 'smooth', block: 'start' });
    },
    [scrollTrigger],
  );

  if (status === 'failed') {
    return (
      <div className="border-t border-border pt-8">
        <EmptyState
          title="Your statistics could not be loaded"
          description="Check your connection and try again."
        >
          <Button onClick={() => void loadStudy()}>Try again</Button>
        </EmptyState>
      </div>
    );
  }
  if (status === 'loading') return null;

  return (
    <div className="space-y-8">
      <section
        id="study-statistics"
        ref={statsRef}
        aria-labelledby="study-statistics-heading"
        className="space-y-4 border-t border-border pt-8"
      >
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <div>
            <p className="flex items-center gap-1.5 text-xs font-medium text-fg-muted">
              <ChartNoAxesColumn aria-hidden className="size-3.5" />
              Statistics
            </p>
            <WeekHeadline hours={weekHours(sessions, now)} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {isStatsExpanded && (
              <SegmentedControl
                label="Time range"
                options={RANGES}
                value={range}
                onValueChange={setRange}
              />
            )}
            <Button
              variant="secondary"
              size="sm"
              onClick={() => openStudyDialog({ type: 'performance-review' })}
            >
              {isGeneratingReview ? (
                <Spinner className="size-3.5 text-accent" />
              ) : (
                <Sparkles aria-hidden className="size-3.5 text-accent" />
              )}
              Performance review
              {reportCount > 0 && (
                <span className="rounded-full bg-accent-soft px-1.5 py-0.5 text-[11px] font-medium text-accent tabular-nums">
                  {reportCount}
                </span>
              )}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              aria-expanded={isStatsExpanded}
              onClick={() => onToggleStats(!isStatsExpanded)}
            >
              {isStatsExpanded ? (
                <>
                  Show less
                  <ChevronUp aria-hidden className="size-4" />
                </>
              ) : (
                <>
                  Expand statistics
                  <ChevronDown aria-hidden className="size-4" />
                </>
              )}
            </Button>
          </div>
        </div>

        <StatsCards metrics={metrics} range={range} />

        {isStatsExpanded && (
          <div className="space-y-4">
            <ActivityChart sessions={sessions} breaks={breaks} range={range} now={now} />
            <div className="grid gap-4 lg:grid-cols-2">
              <BreaksCard breaks={breaks} range={range} now={now} />
              <NotebookTimes sessions={sessions} range={range} now={now} />
            </div>
            <div className="grid gap-4 lg:grid-cols-2">
              <DayTracker days={days} breaks={breaks} now={now} />
              <TimesOfDay sessions={sessions} range={range} now={now} />
            </div>
          </div>
        )}
      </section>

      <div className="border-t border-border pt-8">
        <StudySchedule sessions={sessions} days={days} now={now} />
      </div>
    </div>
  );
}

function WeekHeadline({ hours: { thisWeek, lastWeekByNow } }: { hours: WeekHours }) {
  const difference = Math.round((thisWeek - lastWeekByNow) / 60);
  if (thisWeek < 60) {
    return (
      <>
        <h2 id="study-statistics-heading" className="mt-0.5 text-base font-semibold text-balance">
          A fresh week
        </h2>
        <p className="mt-0.5 text-xs text-fg-muted">
          Start a timer or book the first hour to see your trends.
        </p>
      </>
    );
  }
  return (
    <>
      <h2 id="study-statistics-heading" className="mt-0.5 text-base font-semibold text-balance">
        {formatMinutes(thisWeek / 60)} studied this week
      </h2>
      <p className="mt-0.5 text-xs text-fg-muted">
        {lastWeekByNow < 60
          ? 'Keep going.'
          : difference === 0
            ? 'As much as last week by now.'
            : `${formatMinutes(Math.abs(difference))} ${difference > 0 ? 'more' : 'less'} than last week by now.`}
      </p>
    </>
  );
}
