import { CalendarDays, ChevronLeft, ChevronRight, Pencil, Play, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { StudySession } from '@/services/persistence';
import { cn } from '@/shared/lib/cn';
import { Button, IconButton, SegmentedControl } from '@/shared/ui';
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
import { getPlan } from '../../model/plans';
import {
  canModifySession,
  durationBarPercent,
  formatMonthTitle,
  monthGrid,
  pastBooked,
  sessionPlacement,
  timelineBounds,
  upcomingBooked,
  type TimelineBounds,
} from '../../model/schedule';
import {
  endOf,
  startableSession,
  statusOf,
  type BookedSession,
  type DaySummary,
  type SessionStatus,
} from '../../model/sessions';
import { cancelSession } from '../../state/cancelSession';
import { useNotebookStore } from '../../state/notebookStore';
import { startSession } from '../../state/startTimers';
import { openStudyDialog } from '../../state/studyDialogStore';
import { useTimerStore } from '../../state/timerStore';
import { BookButton } from '../BookButton';
import { StatusMark } from '../StatusMark';

type ScheduleView = 'timeline' | 'calendar' | 'list';

const SCHEDULE_VIEWS: ReadonlyArray<{ value: ScheduleView; label: string }> = [
  { value: 'timeline', label: 'Timeline' },
  { value: 'calendar', label: 'Calendar' },
  { value: 'list', label: 'All booked' },
];

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

const STATUS_LABEL: Record<SessionStatus, string> = {
  upcoming: 'Upcoming',
  running: 'In progress',
  done: 'Done',
  partly: 'Partial',
  missed: 'Missed',
};

const BAR_STYLES: Record<SessionStatus, string> = {
  upcoming: 'border border-accent/25 border-l-[3px] border-l-accent bg-accent-soft text-fg',
  running: 'border border-accent bg-accent text-accent-fg',
  done: 'border border-studied/30 border-l-[3px] border-l-studied bg-studied-soft text-fg',
  partly: 'border border-warning/30 border-l-[3px] border-l-warning bg-warning-soft text-fg',
  missed: 'border border-danger/25 border-l-[3px] border-l-danger bg-danger-soft text-fg-muted',
};

const FILL_STYLES: Record<SessionStatus, string> = {
  upcoming: 'bg-accent',
  running: 'bg-accent',
  done: 'bg-studied',
  partly: 'bg-warning',
  missed: 'bg-danger/70',
};

interface StudyScheduleProps {
  sessions: readonly StudySession[];
  days: ReadonlyMap<string, DaySummary>;
  now: Date;
}

export function StudySchedule({ sessions, days, now }: StudyScheduleProps) {
  const [view, setView] = useState<ScheduleView>('timeline');
  const [weekOffset, setWeekOffset] = useState(0);
  const [monthOffset, setMonthOffset] = useState(0);
  const [showAllPast, setShowAllPast] = useState(false);

  const nowMs = now.getTime();
  const upcoming = upcomingBooked(sessions, nowMs);
  const past = pastBooked(sessions, nowMs);

  return (
    <section aria-labelledby="study-schedule" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <CalendarDays aria-hidden className="size-4 text-fg-muted" />
          <h2 id="study-schedule" className="text-base font-semibold">
            Study schedule
          </h2>
          {upcoming.length > 0 && (
            <span className="rounded-full bg-surface-active px-2 py-0.5 text-xs font-medium text-fg-muted tabular-nums">
              {upcoming.length} upcoming
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl
            label="Schedule view"
            options={SCHEDULE_VIEWS}
            value={view}
            onValueChange={setView}
          />
          <BookButton variant="secondary" />
        </div>
      </div>

      {view === 'timeline' && (
        <TimelineView
          days={days}
          upcoming={upcoming}
          now={now}
          weekOffset={weekOffset}
          onWeekOffsetChange={setWeekOffset}
          onShowAllBooked={() => setView('list')}
        />
      )}
      {view === 'calendar' && (
        <CalendarView
          days={days}
          now={now}
          monthOffset={monthOffset}
          onMonthOffsetChange={setMonthOffset}
        />
      )}
      {view === 'list' && (
        <AllBookedView
          upcoming={upcoming}
          past={past}
          now={now}
          showAllPast={showAllPast}
          onToggleShowAllPast={() => setShowAllPast((value) => !value)}
        />
      )}
    </section>
  );
}

interface TimelineViewProps {
  days: ReadonlyMap<string, DaySummary>;
  upcoming: readonly BookedSession[];
  now: Date;
  weekOffset: number;
  onWeekOffsetChange: (offset: number) => void;
  onShowAllBooked: () => void;
}

function TimelineView({
  days,
  upcoming,
  now,
  weekOffset,
  onWeekOffsetChange,
  onShowAllBooked,
}: TimelineViewProps) {
  const week = weekDays(addDays(startOfWeek(now), weekOffset * 7));
  const weekKeySet = new Set(week.map((day) => dayKey(day)));
  const weekBooked = week.flatMap((day) => days.get(dayKey(day))?.booked ?? []);
  const bounds = timelineBounds(weekBooked);
  const weekPlannedMinutes = weekBooked.reduce((sum, session) => sum + session.plannedMinutes, 0);
  const [first, last] = [week[0] ?? now, week.at(-1) ?? now];
  const title =
    { [-1]: 'Last week', 0: 'This week', 1: 'Next week' }[weekOffset] ??
    `${formatDate(first)} – ${formatDate(last)}`;
  const upcomingOutsideWeek = upcoming.filter(
    (session) => !weekKeySet.has(dayKey(session.startsAt)),
  );

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-surface-raised shadow-xs">
      <div className="flex flex-wrap items-center gap-2 px-4 py-3">
        <div className="mr-auto flex items-baseline gap-2">
          <h3 aria-live="polite" className="text-sm font-semibold">
            {title}
          </h3>
          {weekPlannedMinutes > 0 && (
            <span className="text-xs text-fg-muted tabular-nums">
              {formatMinutes(weekPlannedMinutes)} planned
            </span>
          )}
        </div>
        {weekOffset !== 0 && (
          <Button variant="ghost" size="sm" onClick={() => onWeekOffsetChange(0)}>
            Today
          </Button>
        )}
        <IconButton
          label="Week before"
          size="sm"
          onClick={() => onWeekOffsetChange(weekOffset - 1)}
        >
          <ChevronLeft />
        </IconButton>
        <IconButton label="Week after" size="sm" onClick={() => onWeekOffsetChange(weekOffset + 1)}>
          <ChevronRight />
        </IconButton>
      </div>

      <div className="hidden border-t border-border bg-surface-sidebar/60 sm:flex">
        <div className="w-28 shrink-0 px-3 py-1.5 text-[11px] font-medium text-fg-muted">Day</div>
        <div className="relative h-7 flex-1">
          {bounds.hours.map((hour) => {
            const pct = ((hour - bounds.startHour) / (bounds.endHour - bounds.startHour)) * 100;
            if (pct >= 100) return null;
            return (
              <span
                key={hour}
                style={{ left: `${pct}%` }}
                className="absolute top-1.5 -translate-x-1 text-[11px] text-fg-muted tabular-nums"
              >
                {formatHour(hour)}
              </span>
            );
          })}
        </div>
      </div>

      <div className="divide-y divide-border border-t border-border">
        {week.map((day) => (
          <TimelineDayRow
            key={dayKey(day)}
            day={day}
            booked={days.get(dayKey(day))?.booked ?? []}
            bounds={bounds}
            now={now}
          />
        ))}
      </div>

      {upcomingOutsideWeek.length > 0 && (
        <div className="space-y-2 border-t border-border bg-surface-sidebar/40 px-4 py-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-fg-muted">
              Upcoming outside this week ({upcomingOutsideWeek.length})
            </span>
            <Button variant="ghost" size="sm" onClick={onShowAllBooked}>
              See all booked
            </Button>
          </div>
          <div className="divide-y divide-border">
            {upcomingOutsideWeek.slice(0, 3).map((session) => (
              <CompactSessionRow key={session.id} session={session} now={now} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

interface TimelineDayRowProps {
  day: Date;
  booked: readonly BookedSession[];
  bounds: TimelineBounds;
  now: Date;
}

function TimelineDayRow({ day, booked, bounds, now }: TimelineDayRowProps) {
  const isToday = dayKey(day) === dayKey(now);
  const isPast = dayKey(day) < dayKey(now);
  const dayMinutes = booked.reduce((sum, session) => sum + session.plannedMinutes, 0);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const minBound = bounds.startHour * 60;
  const maxBound = bounds.endHour * 60;
  const showNowLine = isToday && nowMinutes >= minBound && nowMinutes <= maxBound;
  const nowPct = ((nowMinutes - minBound) / Math.max(60, maxBound - minBound)) * 100;

  return (
    <div
      aria-label={formatDay(day, now)}
      className={cn('group/row flex flex-col sm:flex-row', isToday && 'bg-accent-soft/25')}
    >
      <div className="flex items-center justify-between gap-2 px-3 py-2 sm:w-28 sm:shrink-0 sm:flex-col sm:items-start sm:justify-center sm:gap-0.5">
        <div className="flex items-center gap-1.5 text-xs">
          <span className={cn('text-fg-muted', isToday && 'font-semibold text-fg')}>
            {formatWeekday(day)}
          </span>
          <span
            className={cn(
              'tabular-nums',
              isToday
                ? 'rounded-full bg-accent px-1.5 py-0.5 text-[11px] font-semibold text-accent-fg'
                : 'text-fg-muted',
            )}
          >
            {day.getDate()}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          {dayMinutes > 0 && (
            <span className="text-[11px] text-fg-muted tabular-nums">
              {formatMinutes(dayMinutes)}
            </span>
          )}
          {!isPast && (
            <button
              type="button"
              aria-label={`Book a session for ${formatDay(day, now)}`}
              onClick={() => openStudyDialog({ type: 'book', day })}
              className="pressable flex size-5 items-center justify-center rounded text-fg-subtle opacity-0 hover:bg-surface-hover hover:text-fg focus-visible:opacity-100 group-hover/row:opacity-100 pointer-coarse:size-7 pointer-coarse:opacity-100"
            >
              <Plus aria-hidden className="size-3.5" />
            </button>
          )}
        </div>
      </div>

      <div className="relative hidden min-h-11 flex-1 py-1.5 pr-2 sm:flex sm:flex-col sm:justify-center">
        {bounds.hours.map((hour) => {
          const pct = ((hour - bounds.startHour) / (bounds.endHour - bounds.startHour)) * 100;
          if (pct <= 0 || pct >= 100) return null;
          return (
            <span
              key={hour}
              aria-hidden
              style={{ left: `${pct}%` }}
              className="pointer-events-none absolute inset-y-0 border-l border-border/70"
            />
          );
        })}

        {showNowLine && (
          <span
            aria-hidden
            style={{ left: `${nowPct}%` }}
            className="pointer-events-none absolute inset-y-0 z-10 w-px bg-accent/70"
          />
        )}

        {booked.length === 0 ? (
          !isPast && (
            <div className="flex h-8 items-center px-2">
              <button
                type="button"
                onClick={() => openStudyDialog({ type: 'book', day })}
                className="pressable inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-fg-subtle opacity-0 hover:bg-surface-hover hover:text-fg focus-visible:opacity-100 group-hover/row:opacity-100 pointer-coarse:opacity-100"
              >
                <Plus aria-hidden className="size-3.5" />
                Book
              </button>
            </div>
          )
        ) : (
          <div className="space-y-1.5">
            {booked.map((session) => (
              <TimelineBarRow key={session.id} session={session} bounds={bounds} now={now} />
            ))}
          </div>
        )}
      </div>

      {booked.length > 0 && (
        <div className="space-y-1.5 px-3 pb-2.5 sm:hidden">
          {booked.map((session) => (
            <CompactSessionRow key={session.id} session={session} now={now} hideDate />
          ))}
        </div>
      )}
    </div>
  );
}

function TimelineBarRow({
  session,
  bounds,
  now,
}: {
  session: BookedSession;
  bounds: TimelineBounds;
  now: Date;
}) {
  const timedId = useTimerStore((s) => s.timer?.sessionId);
  const nowMs = now.getTime();
  const status = statusOf(session, nowMs);
  const placement = sessionPlacement(session, bounds);
  const isModifiable = canModifySession(session, nowMs);
  const isStartable = startableSession([session], nowMs) !== null && timedId !== session.id;
  const startLabel = formatTime(session.startsAt);
  const endLabel = formatTime(new Date(endOf(session)));
  const durationLabel = formatMinutes(session.plannedMinutes);
  const barLabel = `${startLabel} to ${endLabel} · ${session.title} · ${durationLabel}`;

  return (
    <div className="group/session relative h-9">
      <button
        type="button"
        data-duration-minutes={session.plannedMinutes}
        aria-label={barLabel}
        onClick={() => openStudyDialog({ type: 'session', sessionId: session.id })}
        style={{ left: `${placement.leftPct}%`, width: `max(14px, ${placement.widthPct}%)` }}
        className={cn(
          'pressable absolute inset-y-0.5 flex items-center overflow-hidden rounded-md px-2 text-left text-xs shadow-2xs hover:brightness-95 focus-visible:z-20',
          BAR_STYLES[status],
        )}
      >
        {placement.labelSide === 'inside' && (
          <span className="flex min-w-0 flex-1 items-center gap-1.5">
            <span className="truncate font-medium">{session.title}</span>
            {placement.widthPct >= 34 && (
              <span className="shrink-0 opacity-75 tabular-nums">
                {startLabel}–{endLabel}
              </span>
            )}
            <span className="ml-auto shrink-0 opacity-80 tabular-nums">{durationLabel}</span>
          </span>
        )}
      </button>

      {placement.labelSide === 'right' && (
        <span
          aria-hidden
          style={{ left: `calc(${placement.leftPct + placement.widthPct}% + 8px)` }}
          className="pointer-events-none absolute inset-y-0 flex max-w-60 items-center truncate text-xs text-fg"
        >
          <span className="truncate font-medium">{session.title}</span>
          <span className="ml-1.5 shrink-0 text-fg-muted tabular-nums">
            {startLabel} · {durationLabel}
          </span>
        </span>
      )}

      {placement.labelSide === 'left' && (
        <span
          aria-hidden
          style={{ right: `calc(${100 - placement.leftPct}% + 8px)` }}
          className="pointer-events-none absolute inset-y-0 flex max-w-60 items-center justify-end truncate text-xs text-fg"
        >
          <span className="truncate font-medium">{session.title}</span>
          <span className="ml-1.5 shrink-0 text-fg-muted tabular-nums">
            {startLabel} · {durationLabel}
          </span>
        </span>
      )}

      {(isStartable || isModifiable) && (
        <div className="absolute inset-y-0.5 right-1 z-20 flex items-center gap-0.5 rounded-md bg-surface-raised/95 px-1 opacity-0 shadow-xs ring-1 ring-border transition-opacity group-focus-within/session:opacity-100 group-hover/session:opacity-100 pointer-coarse:opacity-100">
          {isStartable && (
            <Button size="sm" variant="ghost" onClick={() => startSession(session)}>
              <Play aria-hidden className="size-3.5" />
              Start
            </Button>
          )}
          {isModifiable && (
            <>
              <IconButton
                label={`Edit ${session.title}`}
                size="sm"
                onClick={() => openStudyDialog({ type: 'book', basis: session })}
              >
                <Pencil />
              </IconButton>
              <IconButton
                label={`Cancel ${session.title}`}
                size="sm"
                className="text-fg-muted hover:text-danger"
                onClick={() => void cancelSession(session)}
              >
                <Trash2 />
              </IconButton>
            </>
          )}
        </div>
      )}
    </div>
  );
}

interface CalendarViewProps {
  days: ReadonlyMap<string, DaySummary>;
  now: Date;
  monthOffset: number;
  onMonthOffsetChange: (offset: number) => void;
}

function CalendarView({ days, now, monthOffset, onMonthOffsetChange }: CalendarViewProps) {
  const anchor = new Date(now.getFullYear(), now.getMonth() + monthOffset, 1);
  const grid = monthGrid(anchor);
  const monthIndex = anchor.getMonth();
  const nowMs = now.getTime();

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-surface-raised shadow-xs">
      <div className="flex flex-wrap items-center gap-2 px-4 py-3">
        <h3 aria-live="polite" className="mr-auto text-sm font-semibold">
          {formatMonthTitle(anchor)}
        </h3>
        {monthOffset !== 0 && (
          <Button variant="ghost" size="sm" onClick={() => onMonthOffsetChange(0)}>
            Today
          </Button>
        )}
        <IconButton
          label="Month before"
          size="sm"
          onClick={() => onMonthOffsetChange(monthOffset - 1)}
        >
          <ChevronLeft />
        </IconButton>
        <IconButton
          label="Month after"
          size="sm"
          onClick={() => onMonthOffsetChange(monthOffset + 1)}
        >
          <ChevronRight />
        </IconButton>
      </div>

      <div className="grid grid-cols-7 border-t border-border bg-surface-sidebar/60">
        {WEEKDAYS.map((label) => (
          <div
            key={label}
            className="px-2 py-1.5 text-center text-[11px] font-medium text-fg-muted sm:text-left"
          >
            {label}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-7 divide-x divide-y divide-border border-t border-border">
        {grid.map((day) => {
          const key = dayKey(day);
          const isToday = key === dayKey(now);
          const isPast = key < dayKey(now);
          const isOutside = day.getMonth() !== monthIndex;
          const booked = days.get(key)?.booked ?? [];

          return (
            <div
              key={key}
              aria-label={formatDay(day, now)}
              className={cn(
                'group/cell flex min-h-24 flex-col gap-1 p-1.5 sm:min-h-28 sm:p-2',
                isOutside && 'bg-surface-sidebar/35 text-fg-subtle',
                isToday && 'bg-accent-soft/25',
              )}
            >
              <div className="flex items-center justify-between">
                <span
                  className={cn(
                    'text-xs tabular-nums',
                    isToday
                      ? 'flex size-5 items-center justify-center rounded-full bg-accent text-[11px] font-semibold text-accent-fg'
                      : 'text-fg-muted',
                  )}
                >
                  {day.getDate()}
                </span>
                {!isPast && (
                  <button
                    type="button"
                    aria-label={`Book a session for ${formatDay(day, now)}`}
                    onClick={() => openStudyDialog({ type: 'book', day })}
                    className="pressable flex size-5 items-center justify-center rounded text-fg-subtle opacity-0 hover:bg-surface-hover hover:text-fg focus-visible:opacity-100 group-hover/cell:opacity-100 pointer-coarse:opacity-100"
                  >
                    <Plus aria-hidden className="size-3.5" />
                  </button>
                )}
              </div>

              <div className="flex flex-col gap-1">
                {booked.map((session) => {
                  const status = statusOf(session, nowMs);
                  const barPct = durationBarPercent(session.plannedMinutes);
                  return (
                    <button
                      key={session.id}
                      type="button"
                      data-duration-minutes={session.plannedMinutes}
                      onClick={() => openStudyDialog({ type: 'session', sessionId: session.id })}
                      className="pressable w-full rounded-md bg-surface-raised px-1.5 py-1 text-left shadow-2xs ring-1 ring-border hover:ring-border-strong"
                    >
                      <span className="flex items-center gap-1 text-[11px] leading-tight">
                        <span className="hidden shrink-0 text-fg-muted tabular-nums sm:inline">
                          {formatTime(session.startsAt)}
                        </span>
                        <span className="min-w-0 truncate font-medium text-fg">
                          {session.title}
                        </span>
                      </span>
                      <span className="mt-1 flex items-center gap-1.5">
                        <span
                          aria-hidden
                          className="block h-1.5 flex-1 overflow-hidden rounded-full bg-surface-active"
                        >
                          <span
                            style={{ width: `${barPct}%` }}
                            className={cn('block h-full rounded-full', FILL_STYLES[status])}
                          />
                        </span>
                        <span className="hidden shrink-0 text-[10px] text-fg-muted tabular-nums sm:inline">
                          {formatMinutes(session.plannedMinutes)}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

interface AllBookedViewProps {
  upcoming: readonly BookedSession[];
  past: readonly BookedSession[];
  now: Date;
  showAllPast: boolean;
  onToggleShowAllPast: () => void;
}

function AllBookedView({
  upcoming,
  past,
  now,
  showAllPast,
  onToggleShowAllPast,
}: AllBookedViewProps) {
  const visiblePast = showAllPast ? past : past.slice(0, 8);

  return (
    <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface-raised shadow-xs">
      <div className="p-4 sm:p-5">
        <h3 className="text-sm font-semibold">Upcoming ({upcoming.length})</h3>
        {upcoming.length === 0 ? (
          <div className="mt-3 flex flex-col items-center gap-3 rounded-lg bg-surface-hover px-4 py-6 text-center">
            <p className="text-sm text-fg-muted">No upcoming study sessions booked yet.</p>
            <BookButton />
          </div>
        ) : (
          <div className="mt-3 divide-y divide-border border-t border-border">
            {upcoming.map((session) => (
              <SessionListRow key={session.id} session={session} now={now} />
            ))}
          </div>
        )}
      </div>

      {past.length > 0 && (
        <div className="p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">Past sessions ({past.length})</h3>
            {past.length > 8 && (
              <Button variant="ghost" size="sm" onClick={onToggleShowAllPast}>
                {showAllPast ? 'Show fewer' : `Show all ${past.length}`}
              </Button>
            )}
          </div>
          <div className="mt-3 divide-y divide-border border-t border-border">
            {visiblePast.map((session) => (
              <SessionListRow key={session.id} session={session} now={now} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function SessionListRow({ session, now }: { session: BookedSession; now: Date }) {
  const notebook = useNotebookStore((s) => s.notebooks.find(({ id }) => id === session.notebookId));
  const timedId = useTimerStore((s) => s.timer?.sessionId);
  const nowMs = now.getTime();
  const status = statusOf(session, nowMs);
  const isModifiable = canModifySession(session, nowMs);
  const isStartable = startableSession([session], nowMs) !== null && timedId !== session.id;
  const isOver = status !== 'upcoming' && status !== 'running';
  const canReview =
    isOver && session.goals.length > 0 && session.reviewedAt === null && status !== 'missed';
  const barPct = durationBarPercent(session.plannedMinutes);
  const start = new Date(session.startsAt);
  const metaParts = [
    formatDay(start, now),
    `${formatTime(start)}–${formatTime(new Date(endOf(session)))}`,
    getPlan(session.plan).name,
    ...(notebook && notebook.name !== session.title ? [notebook.name] : []),
    ...(session.goals.length > 0
      ? [session.goals.length === 1 ? '1 goal' : `${session.goals.length} goals`]
      : []),
  ];

  return (
    <div className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:gap-4">
      <button
        type="button"
        onClick={() => openStudyDialog({ type: 'session', sessionId: session.id })}
        className="pressable flex min-w-0 flex-1 items-start gap-2.5 text-left"
      >
        <StatusMark status={status} className="mt-1" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="truncate font-medium text-fg">{session.title}</span>
            {isOver && <span className="text-xs text-fg-muted">{STATUS_LABEL[status]}</span>}
          </div>
          <p className="mt-0.5 text-xs text-fg-muted">{metaParts.join(' · ')}</p>
          {isOver && session.studiedSeconds >= 60 && (
            <p className="mt-0.5 text-xs text-fg-muted tabular-nums">
              {formatMinutes(session.studiedSeconds / 60)} studied of{' '}
              {formatMinutes(session.plannedMinutes)}
            </p>
          )}
        </div>
      </button>

      <div className="flex items-center gap-2 sm:w-36 sm:shrink-0">
        <span
          aria-hidden
          className="block h-1.5 flex-1 overflow-hidden rounded-full bg-surface-active"
        >
          <span
            style={{ width: `${barPct}%` }}
            className={cn('block h-full rounded-full', FILL_STYLES[status])}
          />
        </span>
        <span className="w-14 shrink-0 text-right text-xs text-fg-muted tabular-nums">
          {formatMinutes(session.plannedMinutes)}
        </span>
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-1.5 sm:justify-end">
        {isStartable && (
          <Button size="sm" variant="primary" onClick={() => startSession(session)}>
            Start
          </Button>
        )}
        {isModifiable && (
          <>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => openStudyDialog({ type: 'book', basis: session })}
            >
              Edit
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="text-danger"
              onClick={() => void cancelSession(session)}
            >
              Cancel
            </Button>
          </>
        )}
        {canReview && (
          <Button
            size="sm"
            variant="primary"
            onClick={() => openStudyDialog({ type: 'review', sessionId: session.id })}
          >
            Look back
          </Button>
        )}
        {isOver && (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => openStudyDialog({ type: 'book', basis: session, isCopy: true })}
          >
            Book again
          </Button>
        )}
      </div>
    </div>
  );
}

function CompactSessionRow({
  session,
  now,
  hideDate = false,
}: {
  session: BookedSession;
  now: Date;
  hideDate?: boolean;
}) {
  const timedId = useTimerStore((s) => s.timer?.sessionId);
  const nowMs = now.getTime();
  const status = statusOf(session, nowMs);
  const isModifiable = canModifySession(session, nowMs);
  const isStartable = startableSession([session], nowMs) !== null && timedId !== session.id;
  const start = new Date(session.startsAt);
  const barPct = durationBarPercent(session.plannedMinutes);
  const timeText = hideDate
    ? `${formatTime(start)}–${formatTime(new Date(endOf(session)))}`
    : `${formatDay(start, now)}, ${formatTime(start)}`;

  return (
    <div className="flex items-center gap-2 py-2">
      <button
        type="button"
        onClick={() => openStudyDialog({ type: 'session', sessionId: session.id })}
        className="pressable flex min-w-0 flex-1 flex-col gap-1 text-left"
      >
        <span className="flex items-center gap-1.5 text-xs">
          <StatusMark status={status} className="size-3" />
          <span className="min-w-0 truncate font-medium text-fg">{session.title}</span>
          <span className="shrink-0 text-fg-muted tabular-nums">{timeText}</span>
        </span>
        <span className="flex items-center gap-2 pl-4.5">
          <span
            aria-hidden
            className="block h-1.5 w-24 overflow-hidden rounded-full bg-surface-active"
          >
            <span
              style={{ width: `${barPct}%` }}
              className={cn('block h-full rounded-full', FILL_STYLES[status])}
            />
          </span>
          <span className="text-[11px] text-fg-muted tabular-nums">
            {formatMinutes(session.plannedMinutes)}
          </span>
        </span>
      </button>

      <div className="flex shrink-0 items-center gap-0.5">
        {isStartable && (
          <Button size="sm" variant="ghost" onClick={() => startSession(session)}>
            <Play aria-hidden className="size-3.5" />
            Start
          </Button>
        )}
        {isModifiable && (
          <>
            <IconButton
              label={`Edit ${session.title}`}
              size="sm"
              onClick={() => openStudyDialog({ type: 'book', basis: session })}
            >
              <Pencil />
            </IconButton>
            <IconButton
              label={`Cancel ${session.title}`}
              size="sm"
              className="text-fg-muted hover:text-danger"
              onClick={() => void cancelSession(session)}
            >
              <Trash2 />
            </IconButton>
          </>
        )}
      </div>
    </div>
  );
}

function formatHour(hour: number): string {
  return `${String(hour).padStart(2, '0')}:00`;
}
