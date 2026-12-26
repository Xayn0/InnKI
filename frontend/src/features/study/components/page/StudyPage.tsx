/** The Statistics dashboard: focus & break totals, daily activity chart, breaks tracker, notebooks, and weekly plan. */
import { useMemo, useState } from 'react';
import { Button, EmptyState, SegmentedControl } from '@/shared/ui';
import { useNow } from '../../hooks/useNow';
import { formatMinutes } from '../../model/days';
import { summaryMetrics, weekHours, type StatsRange, type WeekHours } from '../../model/insights';
import { summarizeDays } from '../../model/sessions';
import { loadStudy } from '../../state/studyClock';
import { useStudyStore } from '../../state/studyStore';
import { BookButton } from '../BookButton';
import { ActivityChart } from './ActivityChart';
import { BreaksCard } from './BreaksCard';
import { DayTracker } from './DayTracker';
import { NotebookTimes } from './NotebookTimes';
import { StatsCards } from './StatsCards';
import { TimesOfDay } from './TimesOfDay';
import { WeekPlan } from './WeekPlan';

const RANGES: ReadonlyArray<{ value: StatsRange; label: string }> = [
  { value: '7d', label: '7d' },
  { value: '30d', label: '30d' },
  { value: 'all', label: 'All' },
];

export function StudyPage() {
  const now = useNow();
  const [range, setRange] = useState<StatsRange>('30d');
  const { status, sessions, breaks } = useStudyStore();
  const days = useMemo(() => summarizeDays(sessions, now.getTime()), [sessions, now]);
  const metrics = useMemo(
    () => summaryMetrics(sessions, breaks, range, now),
    [sessions, breaks, range, now],
  );

  if (status === 'failed') {
    return (
      <EmptyState
        title="Your statistics could not be loaded"
        description="Check your connection and try again."
      >
        <Button onClick={() => void loadStudy()}>Try again</Button>
      </EmptyState>
    );
  }
  if (status === 'loading') return null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <WeekHeadline hours={weekHours(sessions, now)} />
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl
            label="Time range"
            options={RANGES}
            value={range}
            onValueChange={setRange}
          />
          <BookButton />
        </div>
      </div>

      <StatsCards metrics={metrics} range={range} />
      <ActivityChart sessions={sessions} breaks={breaks} range={range} now={now} />

      <div className="grid gap-4 lg:grid-cols-2">
        <BreaksCard breaks={breaks} range={range} now={now} />
        <NotebookTimes sessions={sessions} range={range} now={now} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <DayTracker days={days} breaks={breaks} now={now} />
        <TimesOfDay sessions={sessions} range={range} now={now} />
      </div>

      <WeekPlan days={days} now={now} />
    </div>
  );
}

function WeekHeadline({ hours: { thisWeek, lastWeekByNow } }: { hours: WeekHours }) {
  const difference = Math.round((thisWeek - lastWeekByNow) / 60);
  if (thisWeek < 60) {
    return (
      <div>
        <h1 className="text-xl font-semibold text-balance">A fresh week</h1>
        <p className="mt-1 text-fg-muted">
          Start a timer or book the first hour to see your trends.
        </p>
      </div>
    );
  }
  return (
    <div>
      <h1 className="text-xl font-semibold text-balance">
        {formatMinutes(thisWeek / 60)} studied this week
      </h1>
      <p className="mt-1 text-fg-muted">
        {lastWeekByNow < 60
          ? 'Keep going.'
          : difference === 0
            ? 'As much as last week by now.'
            : `${formatMinutes(Math.abs(difference))} ${difference > 0 ? 'more' : 'less'} than last week by now.`}
      </p>
    </div>
  );
}
