/**
 * The timetable: seven days with what is booked on them, and nothing else. It has no empty hours on
 * purpose. A plan for the week should not look like a list of all the time that is left.
 */
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { useState } from 'react';
import { cn } from '@/shared/lib/cn';
import { Button, IconButton } from '@/shared/ui';
import {
  addDays,
  dayKey,
  formatDate,
  formatDay,
  formatMinutes,
  formatTime,
  formatWeekday,
  startOfWeek,
  weekDays,
} from '../../model/days';
import { statusOf, type BookedSession, type DaySummary } from '../../model/sessions';
import { openStudyDialog } from '../../state/studyDialogStore';
import { StatusMark } from '../StatusMark';

interface WeekPlanProps {
  days: ReadonlyMap<string, DaySummary>;
  now: Date;
}

export function WeekPlan({ days, now }: WeekPlanProps) {
  const [offset, setOffset] = useState(0);
  const week = weekDays(addDays(startOfWeek(now), offset * 7));
  const isEmpty = week.every((day) => !days.get(dayKey(day))?.booked.length);
  const [first, last] = [week[0] ?? now, week.at(-1) ?? now];
  const title =
    { [-1]: 'Last week', 0: 'This week', 1: 'Next week' }[offset] ??
    `${formatDate(first)} to ${formatDate(last)}`;

  return (
    <section
      aria-labelledby="week-plan"
      className="rounded-xl border border-border bg-surface-raised p-5 shadow-xs"
    >
      <div className="flex items-center gap-1">
        <h2 id="week-plan" aria-live="polite" className="mr-auto text-sm font-semibold">
          {title}
        </h2>
        {offset !== 0 && (
          <Button variant="ghost" size="sm" onClick={() => setOffset(0)}>
            Today
          </Button>
        )}
        <IconButton label="Week before" size="sm" onClick={() => setOffset(offset - 1)}>
          <ChevronLeft />
        </IconButton>
        <IconButton label="Week after" size="sm" onClick={() => setOffset(offset + 1)}>
          <ChevronRight />
        </IconButton>
      </div>
      <ol className="mt-3 flex flex-col sm:grid sm:grid-cols-7 sm:gap-1.5">
        {week.map((day) => (
          <Day
            key={dayKey(day)}
            day={day}
            booked={days.get(dayKey(day))?.booked ?? []}
            now={now}
            isWeekEmpty={isEmpty}
          />
        ))}
      </ol>
    </section>
  );
}

interface DayProps {
  day: Date;
  booked: BookedSession[];
  now: Date;
  /** Seven tall empty boxes would be no invitation. Without a plan, there is only a row of buttons. */
  isWeekEmpty: boolean;
}

function Day({ day, booked, now, isWeekEmpty }: DayProps) {
  const isToday = dayKey(day) === dayKey(now);
  const isPast = dayKey(day) < dayKey(now);
  const isThisWeek = dayKey(startOfWeek(day)) === dayKey(startOfWeek(now));
  return (
    <li
      aria-label={formatDay(day, now)}
      className={cn(
        'group flex gap-3 border-t border-border py-2 sm:flex-col sm:gap-2 sm:rounded-lg sm:border-0 sm:p-2',
        isToday ? 'sm:bg-surface-active' : 'sm:bg-surface-hover',
        !isWeekEmpty && 'sm:min-h-34',
        // On a phone, the days are a list. It begins with what is still to come.
        isPast && (isThisWeek || booked.length === 0) && 'max-sm:hidden',
      )}
    >
      <p
        className={cn(
          'flex w-14 shrink-0 items-baseline gap-1.5 text-xs text-fg-muted max-sm:pt-2 sm:w-auto sm:px-1',
          isToday && 'font-semibold text-fg',
        )}
      >
        {formatWeekday(day)}
        <span className="tabular-nums">{day.getDate()}</span>
      </p>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        {booked.map((session) => (
          <SessionCard key={session.id} session={session} now={now} />
        ))}
        {!isPast && (
          <button
            type="button"
            aria-label={`Book a session for ${formatDay(day, now)}`}
            onClick={() => openStudyDialog({ type: 'book', day })}
            className={cn(
              'pressable flex h-8 items-center justify-center rounded-md text-fg-subtle hover:bg-surface-hover hover:text-fg pointer-coarse:h-10',
              // Quiet until the day is pointed at, so that the plan and not the gaps stand out.
              !isWeekEmpty &&
                'opacity-0 group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100',
            )}
          >
            <Plus aria-hidden className="size-4" />
          </button>
        )}
      </div>
    </li>
  );
}

function SessionCard({ session, now }: { session: BookedSession; now: Date }) {
  const status = statusOf(session, now.getTime());
  const isAhead = status === 'upcoming' || status === 'running';
  return (
    <button
      type="button"
      onClick={() => openStudyDialog({ type: 'session', sessionId: session.id })}
      className={cn(
        'pressable w-full rounded-md bg-surface-raised px-2 py-1.5 text-left shadow-xs ring-1 ring-border hover:ring-border-strong',
        status === 'running' && 'ring-accent hover:ring-accent',
      )}
    >
      <span className="flex items-center gap-1.5 text-xs text-fg-muted">
        <span className="flex-1 truncate tabular-nums">{formatTime(session.startsAt)}</span>
        {!isAhead && <StatusMark status={status} className="size-3" />}
      </span>
      <span
        className={cn(
          'mt-0.5 line-clamp-2 leading-snug font-medium wrap-anywhere',
          !isAhead && 'text-fg-muted',
        )}
      >
        {session.title}
      </span>
      <span className="block text-xs text-fg-muted">{formatMinutes(session.plannedMinutes)}</span>
      {!isAhead && <span className="sr-only">{status}</span>}
    </button>
  );
}
