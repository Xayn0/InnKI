/** The study half of the dashboard: what is planned, whether it happened, and what that shows. */
import { useMemo } from 'react';
import { Button, EmptyState } from '@/shared/ui';
import { useNow } from '../../hooks/useNow';
import { formatMinutes } from '../../model/days';
import { weekHours, type WeekHours } from '../../model/insights';
import { startOf, summarizeDays } from '../../model/sessions';
import { loadStudy } from '../../state/studyClock';
import { useStudyStore } from '../../state/studyStore';
import { BookButton } from '../BookButton';
import { DayTracker } from './DayTracker';
import { NotebookTimes } from './NotebookTimes';
import { TimesOfDay } from './TimesOfDay';
import { WeekPlan } from './WeekPlan';

export function StudyPage() {
  const now = useNow();
  const { status, sessions } = useStudyStore();
  const days = useMemo(() => summarizeDays(sessions, now.getTime()), [sessions, now]);
  // Before anything has happened there is nothing to look back on, and empty charts only discourage.
  const hasPast = sessions.some((session) => startOf(session) < now.getTime());

  if (status === 'failed') {
    return (
      <EmptyState
        title="Your study sessions could not be loaded"
        description="Check your connection and try again."
      >
        <Button onClick={() => void loadStudy()}>Try again</Button>
      </EmptyState>
    );
  }
  if (status === 'loading') return null;
  return (
    <div className="space-y-10">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <WeekHeadline hours={weekHours(sessions, now)} />
        <BookButton />
      </div>
      <WeekPlan days={days} now={now} />
      {hasPast && (
        <div className="grid gap-x-12 gap-y-10 border-t border-border pt-8 md:grid-cols-2">
          <div className="space-y-10">
            <DayTracker days={days} now={now} />
            <TimesOfDay sessions={sessions} now={now} />
          </div>
          <NotebookTimes sessions={sessions} now={now} />
        </div>
      )}
    </div>
  );
}

function WeekHeadline({ hours: { thisWeek, lastWeekByNow } }: { hours: WeekHours }) {
  const difference = Math.round((thisWeek - lastWeekByNow) / 60);
  if (thisWeek < 60) {
    return (
      <div>
        <h1 className="text-xl font-semibold text-balance">A fresh week</h1>
        <p className="mt-1 text-fg-muted">Book the first hour and the rest gets easier.</p>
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
