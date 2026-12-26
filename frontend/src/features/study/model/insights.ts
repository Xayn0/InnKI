/**
 * What the Statistics dashboard says about somebody's studying and breaks. Only what helps decide
 * what to do next: how much focus and break time, where it went, and which hours work best.
 */
import type { StudyBreak, StudySession } from '@/services/persistence';
import { addDays, dayKey, formatDate, formatWeekday, startOfDay, startOfWeek } from './days';
import { isBooked, startOf, statusOf, type BookedSession } from './sessions';

/** Habits change, so older sessions say little about the present ones. */
export const RECENT_DAYS = 30;

export type StatsRange = '7d' | '30d' | 'all';

export function rangeDays(range: StatsRange): number | null {
  if (range === '7d') return 7;
  if (range === '30d') return 30;
  return null;
}

function rangeCutoffMs(range: StatsRange, now: Date): number {
  const days = rangeDays(range);
  return days === null ? -Infinity : addDays(startOfDay(now), -(days - 1)).getTime();
}

export interface WeekHours {
  thisWeek: number;
  /** Up to the same moment of the week before, or every Monday would look like a failure. */
  lastWeekByNow: number;
}

/** In seconds. */
export function weekHours(sessions: readonly StudySession[], now: Date): WeekHours {
  const monday = startOfWeek(now);
  const between = (from: Date, to: Date) =>
    sessions
      .filter((session) => startOf(session) >= from.getTime() && startOf(session) < to.getTime())
      .reduce((sum, { studiedSeconds }) => sum + studiedSeconds, 0);
  return {
    thisWeek: between(monday, addDays(monday, 7)),
    lastWeekByNow: between(addDays(monday, -7), addDays(now, -7)),
  };
}

export interface SummaryMetrics {
  focusSeconds: number;
  sessionCount: number;
  breakSeconds: number;
  breakCount: number;
  avgBreakSeconds: number;
  /** Share of focus+break time spent focusing, from 0 to 1, or null when neither happened. */
  focusShare: number | null;
  bookedKept: number;
  bookedTotal: number;
  currentStreakDays: number;
  bestStreakDays: number;
}

export function summaryMetrics(
  sessions: readonly StudySession[],
  breaks: readonly StudyBreak[],
  range: StatsRange,
  now: Date,
): SummaryMetrics {
  const since = rangeCutoffMs(range, now);
  const nowMs = now.getTime();
  const inRangeSessions = sessions.filter((s) => startOf(s) >= since && startOf(s) <= nowMs);
  const inRangeBreaks = breaks.filter((b) => {
    const start = new Date(b.startsAt).getTime();
    return start >= since && start <= nowMs;
  });

  const focusSeconds = inRangeSessions.reduce((sum, s) => sum + s.studiedSeconds, 0);
  const sessionCount = inRangeSessions.filter((s) => s.studiedSeconds >= 60).length;
  const breakSeconds = inRangeBreaks.reduce((sum, b) => sum + b.durationSeconds, 0);
  const breakCount = inRangeBreaks.length;
  const avgBreakSeconds = breakCount > 0 ? breakSeconds / breakCount : 0;
  const total = focusSeconds + breakSeconds;
  const focusShare = total > 0 ? focusSeconds / total : null;

  const overBooked = inRangeSessions
    .filter(isBooked)
    .filter((session) => !['upcoming', 'running'].includes(statusOf(session, nowMs)));
  const bookedKept = overBooked.filter((session) => isKept(session, now)).length;
  const { current, best } = studyStreaks(sessions, now);

  return {
    focusSeconds,
    sessionCount,
    breakSeconds,
    breakCount,
    avgBreakSeconds,
    focusShare,
    bookedKept,
    bookedTotal: overBooked.length,
    currentStreakDays: current,
    bestStreakDays: best,
  };
}

function studyStreaks(
  sessions: readonly StudySession[],
  now: Date,
): { current: number; best: number } {
  const activeDays = new Set<string>();
  const totals = new Map<string, number>();
  for (const session of sessions) {
    const key = dayKey(session.startsAt);
    totals.set(key, (totals.get(key) ?? 0) + session.studiedSeconds);
  }
  for (const [key, seconds] of totals) {
    if (seconds >= 60) activeDays.add(key);
  }
  if (activeDays.size === 0) return { current: 0, best: 0 };

  let current = 0;
  const today = startOfDay(now);
  let cursor = activeDays.has(dayKey(today)) ? today : addDays(today, -1);
  while (activeDays.has(dayKey(cursor))) {
    current += 1;
    cursor = addDays(cursor, -1);
  }

  const sorted = [...activeDays].sort();
  let best = 0;
  let run = 0;
  let prev: Date | null = null;
  for (const key of sorted) {
    const date = new Date(`${key}T12:00:00`);
    if (prev && Math.round((date.getTime() - prev.getTime()) / 86_400_000) === 1) run += 1;
    else run = 1;
    best = Math.max(best, run);
    prev = date;
  }
  return { current, best };
}

export interface DailyActivityPoint {
  key: string;
  label: string;
  shortDate: string;
  focusSeconds: number;
  breakSeconds: number;
  breakCount: number;
}

export function dailyActivity(
  sessions: readonly StudySession[],
  breaks: readonly StudyBreak[],
  daysCount: number,
  now: Date,
): DailyActivityPoint[] {
  const today = startOfDay(now);
  const focusByDay = new Map<string, number>();
  const breakByDay = new Map<string, { seconds: number; count: number }>();

  for (const session of sessions) {
    const key = dayKey(session.startsAt);
    focusByDay.set(key, (focusByDay.get(key) ?? 0) + session.studiedSeconds);
  }
  for (const studyBreak of breaks) {
    const key = dayKey(studyBreak.startsAt);
    const prev = breakByDay.get(key) ?? { seconds: 0, count: 0 };
    breakByDay.set(key, {
      seconds: prev.seconds + studyBreak.durationSeconds,
      count: prev.count + 1,
    });
  }

  return Array.from({ length: daysCount }, (_, index) => {
    const date = addDays(today, index - daysCount + 1);
    const key = dayKey(date);
    const b = breakByDay.get(key);
    return {
      key,
      label: formatWeekday(date),
      shortDate: formatDate(date),
      focusSeconds: focusByDay.get(key) ?? 0,
      breakSeconds: b?.seconds ?? 0,
      breakCount: b?.count ?? 0,
    };
  });
}

export interface BreakStats {
  totalSeconds: number;
  count: number;
  avgSeconds: number;
  plannedCount: number;
  midSessionCount: number;
  standaloneCount: number;
  onTargetCount: number;
  targetTotalCount: number;
  recent: StudyBreak[];
}

export function breakStats(
  breaks: readonly StudyBreak[],
  range: StatsRange,
  now: Date,
): BreakStats {
  const since = rangeCutoffMs(range, now);
  const nowMs = now.getTime();
  const filtered = breaks
    .filter((b) => {
      const start = new Date(b.startsAt).getTime();
      return start >= since && start <= nowMs;
    })
    .sort((a, b) => new Date(b.startsAt).getTime() - new Date(a.startsAt).getTime());

  const totalSeconds = filtered.reduce((sum, b) => sum + b.durationSeconds, 0);
  const withTarget = filtered.filter((b) => b.targetSeconds !== null && b.targetSeconds > 0);
  const onTargetCount = withTarget.filter(
    (b) => b.durationSeconds <= (b.targetSeconds ?? 0),
  ).length;

  return {
    totalSeconds,
    count: filtered.length,
    avgSeconds: filtered.length > 0 ? totalSeconds / filtered.length : 0,
    plannedCount: filtered.filter((b) => b.kind === 'planned').length,
    midSessionCount: filtered.filter((b) => b.kind === 'mid-session').length,
    standaloneCount: filtered.filter((b) => b.kind === 'standalone').length,
    onTargetCount,
    targetTotalCount: withTarget.length,
    recent: filtered.slice(0, 6),
  };
}

export function breaksByDay(
  breaks: readonly StudyBreak[],
): Map<string, { seconds: number; count: number }> {
  const map = new Map<string, { seconds: number; count: number }>();
  for (const b of breaks) {
    const key = dayKey(b.startsAt);
    const prev = map.get(key) ?? { seconds: 0, count: 0 };
    map.set(key, { seconds: prev.seconds + b.durationSeconds, count: prev.count + 1 });
  }
  return map;
}

export type PartOfDay = 'morning' | 'afternoon' | 'evening' | 'night';

export interface PartOfDayRecord {
  part: PartOfDay;
  label: string;
  hours: string;
  /** Oldest first. */
  sessions: BookedSession[];
  kept: number;
}

const PARTS: ReadonlyArray<{ part: PartOfDay; label: string; hours: string; from: number }> = [
  { part: 'morning', label: 'Morning', hours: '5 to 12', from: 5 },
  { part: 'afternoon', label: 'Afternoon', hours: '12 to 18', from: 12 },
  { part: 'evening', label: 'Evening', hours: '18 to 22', from: 18 },
  { part: 'night', label: 'Night', hours: '22 to 5', from: 22 },
];

/** The booked sessions of the last weeks that are over, by when they began. */
export function followThrough(
  sessions: readonly StudySession[],
  now: Date,
  days: number | null = RECENT_DAYS,
): PartOfDayRecord[] {
  const since = days === null ? -Infinity : addDays(now, -days).getTime();
  const over = sessions
    .filter(isBooked)
    .filter((session) => startOf(session) >= since)
    .filter((session) => !['upcoming', 'running'].includes(statusOf(session, now.getTime())))
    .sort((a, b) => startOf(a) - startOf(b));
  return PARTS.map(({ part, label, hours }) => {
    const own = over.filter((session) => partOf(session) === part);
    return { part, label, hours, sessions: own, kept: own.filter((s) => isKept(s, now)).length };
  });
}

export function isKept(session: BookedSession, now: Date): boolean {
  return statusOf(session, now.getTime()) === 'done';
}

function partOf(session: StudySession): PartOfDay {
  const hour = new Date(session.startsAt).getHours();
  // Before the first part of a day, it is still the night.
  return PARTS.findLast(({ from }) => hour >= from)?.part ?? 'night';
}

/** With fewer sessions than this, a difference is chance. */
const MIN_FOR_PATTERN = 4;
const MIN_DIFFERENCE = 0.35;

export interface Pattern {
  best: PartOfDayRecord;
  worst: PartOfDayRecord;
}

/** The time of the day that works and the one that does not, if there is a clear difference. */
export function findPattern(records: readonly PartOfDayRecord[]): Pattern | null {
  const share = ({ kept, sessions }: PartOfDayRecord) => kept / sessions.length;
  const known = records
    .filter(({ sessions }) => sessions.length >= MIN_FOR_PATTERN)
    .sort((a, b) => share(b) - share(a));
  const [best, worst] = [known[0], known.at(-1)];
  if (!best || !worst || share(best) - share(worst) < MIN_DIFFERENCE) return null;
  return { best, worst };
}

export interface NotebookTime {
  /** Null for time that belongs to no notebook. */
  notebookId: string | null;
  name: string;
  seconds: number;
}

/** Where the time of the selected window went, most first. */
export function timeByNotebook(
  sessions: readonly StudySession[],
  notebooks: ReadonlyArray<{ id: string; name: string }>,
  now: Date,
  days: number | null = RECENT_DAYS,
): NotebookTime[] {
  const since = days === null ? -Infinity : addDays(now, -days).getTime();
  const names = new Map(notebooks.map(({ id, name }) => [id, name]));
  const totals = new Map<string | null, NotebookTime>();
  for (const { notebookId, studiedSeconds, title, ...session } of sessions) {
    if (startOf({ ...session, notebookId, studiedSeconds, title }) < since) continue;
    if (studiedSeconds === 0) continue;
    // A notebook that is gone keeps the name of what was studied in it.
    const name = notebookId === null ? 'No notebook' : (names.get(notebookId) ?? title);
    const total = totals.get(notebookId) ?? { notebookId, name, seconds: 0 };
    totals.set(notebookId, { ...total, seconds: total.seconds + studiedSeconds });
  }
  return [...totals.values()].sort((a, b) => b.seconds - a.seconds);
}
