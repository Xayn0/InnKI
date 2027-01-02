import type { StudyBreak, StudySession } from '@/services/persistence';
import {
  addDays,
  dayKey,
  daysBetween,
  formatDate,
  formatDayNum,
  formatMonthDay,
  formatOrdinalDay,
  formatOrdinalMonthDay,
  formatWeekday,
  startOfDay,
  startOfWeek,
} from './days';
import { isBooked, startOf, statusOf, type BookedSession } from './sessions';

export const RECENT_DAYS = 30;

export type StatsRange = '7d' | '30d' | 'all';

export function rangeDays(range: StatsRange): number | null {
  if (range === '7d') return 7;
  if (range === '30d') return 30;
  return null;
}

function daysCutoffMs(days: number | null, now: Date): number {
  return days === null ? -Infinity : addDays(startOfDay(now), -(days - 1)).getTime();
}

function rangeCutoffMs(range: StatsRange, now: Date): number {
  return daysCutoffMs(rangeDays(range), now);
}

export interface WeekHours {
  thisWeek: number;

  lastWeekByNow: number;
}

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
    if (prev && daysBetween(prev, date) === 1) run += 1;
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

export type ActivityBucketKind = 'day' | 'week';

export interface ActivityPoint {
  key: string;
  kind: ActivityBucketKind;
  fullTitle: string;
  axisLabel: string;
  axisSubLabel: string | null;
  showTick: boolean;
  focusSeconds: number;
  breakSeconds: number;
  sessionCount: number;
  breakCount: number;
  bookedCount: number;
  keptCount: number;
  isCurrent: boolean;
}

export interface ActivitySeries {
  points: ActivityPoint[];
  unit: ActivityBucketKind;
  totalFocusSeconds: number;
  totalBreakSeconds: number;
  avgFocusSeconds: number;
  peakPoint: ActivityPoint | null;
}

interface BucketTotals {
  focusSeconds: number;
  breakSeconds: number;
  sessionCount: number;
  breakCount: number;
  bookedCount: number;
  keptCount: number;
}

const MIN_ALL_DAILY_DAYS = 14;
const MAX_DAILY_DAYS = 30;
const MAX_WEEKLY_BUCKETS = 16;

const CEILING_MINUTES = [
  10, 20, 30, 60, 90, 120, 180, 240, 300, 360, 480, 600, 720, 960, 1200, 1440,
];

export function niceChartCeilingSeconds(rawMaxSeconds: number): number {
  if (rawMaxSeconds <= 0) return 3600;
  const minutes = Math.ceil(rawMaxSeconds / 60);
  const candidate = CEILING_MINUTES.find((step) => step >= minutes);
  if (candidate !== undefined) return candidate * 60;
  return Math.ceil(minutes / 120) * 120 * 60;
}

export function activitySeries(
  sessions: readonly StudySession[],
  breaks: readonly StudyBreak[],
  range: StatsRange,
  now: Date,
): ActivitySeries {
  if (range === '7d') return buildDailyActivitySeries(sessions, breaks, 7, now);
  if (range === '30d') return buildDailyActivitySeries(sessions, breaks, 30, now);

  const today = startOfDay(now);
  const earliest = findEarliestActivityDay(sessions, breaks, now);
  if (earliest === null) {
    return buildDailyActivitySeries(sessions, breaks, MIN_ALL_DAILY_DAYS, now);
  }

  const spanDays = daysBetween(earliest, today) + 1;
  if (spanDays <= MAX_DAILY_DAYS) {
    return buildDailyActivitySeries(sessions, breaks, Math.max(MIN_ALL_DAILY_DAYS, spanDays), now);
  }
  return buildWeeklyActivitySeries(sessions, breaks, earliest, now);
}

export function activitySeriesInRange(
  sessions: readonly StudySession[],
  breaks: readonly StudyBreak[],
  startDay: Date,
  endDay: Date,
  now: Date,
  maxDailyDays = 24,
  maxWeeklyBuckets = MAX_WEEKLY_BUCKETS,
): ActivitySeries {
  const normalizedStart = startOfDay(startDay);
  const normalizedEnd = startOfDay(endDay);
  if (normalizedStart.getTime() > normalizedEnd.getTime()) {
    return finalizeActivitySeries([], 'day');
  }
  const spanDays = daysBetween(normalizedStart, normalizedEnd) + 1;
  if (spanDays <= maxDailyDays) {
    return buildDailyActivitySeries(sessions, breaks, spanDays, now, normalizedEnd);
  }
  return buildWeeklyActivitySeries(
    sessions,
    breaks,
    normalizedStart,
    now,
    normalizedEnd,
    maxWeeklyBuckets,
  );
}

function findEarliestActivityDay(
  sessions: readonly StudySession[],
  breaks: readonly StudyBreak[],
  now: Date,
): Date | null {
  const nowMs = now.getTime();
  const endOfTodayMs = addDays(startOfDay(now), 1).getTime() - 1;
  let earliestMs = Infinity;

  for (const session of sessions) {
    const startMs = startOf(session);
    if (startMs > endOfTodayMs) continue;
    const endedBooked =
      isBooked(session) && !['upcoming', 'running'].includes(statusOf(session, nowMs));
    if (session.studiedSeconds > 0 || endedBooked) {
      earliestMs = Math.min(earliestMs, startMs);
    }
  }

  for (const studyBreak of breaks) {
    const startMs = new Date(studyBreak.startsAt).getTime();
    if (startMs <= endOfTodayMs) {
      earliestMs = Math.min(earliestMs, startMs);
    }
  }

  return Number.isFinite(earliestMs) ? startOfDay(new Date(earliestMs)) : null;
}

function aggregateActivityBuckets(
  sessions: readonly StudySession[],
  breaks: readonly StudyBreak[],
  bucketKeyOf: (date: Date) => string,
  now: Date,
): Map<string, BucketTotals> {
  const nowMs = now.getTime();
  const endOfTodayMs = addDays(startOfDay(now), 1).getTime() - 1;
  const map = new Map<string, BucketTotals>();

  const ensure = (key: string): BucketTotals => {
    const existing = map.get(key);
    if (existing) return existing;
    const created: BucketTotals = {
      focusSeconds: 0,
      breakSeconds: 0,
      sessionCount: 0,
      breakCount: 0,
      bookedCount: 0,
      keptCount: 0,
    };
    map.set(key, created);
    return created;
  };

  for (const session of sessions) {
    const startMs = startOf(session);
    if (startMs > endOfTodayMs) continue;
    const entry = ensure(bucketKeyOf(new Date(session.startsAt)));
    entry.focusSeconds += session.studiedSeconds;
    if (session.studiedSeconds >= 60) entry.sessionCount += 1;
    if (isBooked(session) && !['upcoming', 'running'].includes(statusOf(session, nowMs))) {
      entry.bookedCount += 1;
      if (isKept(session, now)) entry.keptCount += 1;
    }
  }

  for (const studyBreak of breaks) {
    const startMs = new Date(studyBreak.startsAt).getTime();
    if (startMs > endOfTodayMs) continue;
    const entry = ensure(bucketKeyOf(new Date(studyBreak.startsAt)));
    entry.breakSeconds += studyBreak.durationSeconds;
    entry.breakCount += 1;
  }

  return map;
}

function shouldShowAxisTick(index: number, count: number, step: number): boolean {
  if (index === 0 || index === count - 1) return true;
  if (step <= 1) return true;
  const minGapToLast = Math.ceil(step / 2);
  return index % step === 0 && count - 1 - index >= minGapToLast;
}

function buildDailyActivitySeries(
  sessions: readonly StudySession[],
  breaks: readonly StudyBreak[],
  daysCount: number,
  now: Date,
  endDay: Date = startOfDay(now),
): ActivitySeries {
  const todayKey = dayKey(now);
  const buckets = aggregateActivityBuckets(sessions, breaks, dayKey, now);
  const step = daysCount <= 7 ? 1 : daysCount <= 14 ? 3 : daysCount <= 21 ? 4 : 5;

  const points: ActivityPoint[] = Array.from({ length: daysCount }, (_, index) => {
    const date = addDays(endDay, index - daysCount + 1);
    const prevDate = index > 0 ? addDays(endDay, index - daysCount) : null;
    const key = dayKey(date);
    const isCurrent = key === todayKey;
    const totals = buckets.get(key);
    const monthChanged = prevDate !== null && date.getMonth() !== prevDate.getMonth();

    return {
      key,
      kind: 'day',
      fullTitle: isCurrent ? `Today, ${formatOrdinalMonthDay(date)}` : formatOrdinalDay(date),
      axisLabel: daysCount <= 7 ? formatWeekday(date) : formatMonthDay(date),
      axisSubLabel:
        daysCount <= 7 ? (monthChanged ? formatMonthDay(date) : formatDayNum(date)) : null,
      showTick: daysCount <= 7 ? true : shouldShowAxisTick(index, daysCount, step),
      focusSeconds: totals?.focusSeconds ?? 0,
      breakSeconds: totals?.breakSeconds ?? 0,
      sessionCount: totals?.sessionCount ?? 0,
      breakCount: totals?.breakCount ?? 0,
      bookedCount: totals?.bookedCount ?? 0,
      keptCount: totals?.keptCount ?? 0,
      isCurrent,
    };
  });

  return finalizeActivitySeries(points, 'day');
}

function buildWeeklyActivitySeries(
  sessions: readonly StudySession[],
  breaks: readonly StudyBreak[],
  earliestDay: Date,
  now: Date,
  endDay: Date = startOfDay(now),
  maxWeeklyBuckets = MAX_WEEKLY_BUCKETS,
): ActivitySeries {
  const endMonday = startOfWeek(endDay);
  const currentMondayKey = dayKey(startOfWeek(now));
  const earliestMonday = startOfWeek(earliestDay);
  const weeksSpan = Math.floor(daysBetween(earliestMonday, endMonday) / 7) + 1;
  const weeksCount = Math.min(maxWeeklyBuckets, Math.max(1, weeksSpan));
  const buckets = aggregateActivityBuckets(
    sessions,
    breaks,
    (date) => dayKey(startOfWeek(date)),
    now,
  );
  const step = weeksCount <= 6 ? 1 : weeksCount <= 12 ? 2 : 3;

  const points: ActivityPoint[] = Array.from({ length: weeksCount }, (_, index) => {
    const weekStart = addDays(endMonday, (index - weeksCount + 1) * 7);
    const weekEnd = addDays(weekStart, 6);
    const key = dayKey(weekStart);
    const isCurrent = key === currentMondayKey;
    const totals = buckets.get(key);

    return {
      key,
      kind: 'week',
      fullTitle: `Week of ${formatMonthDay(weekStart)} to ${formatMonthDay(weekEnd)}`,
      axisLabel: formatMonthDay(weekStart),
      axisSubLabel: null,
      showTick: shouldShowAxisTick(index, weeksCount, step),
      focusSeconds: totals?.focusSeconds ?? 0,
      breakSeconds: totals?.breakSeconds ?? 0,
      sessionCount: totals?.sessionCount ?? 0,
      breakCount: totals?.breakCount ?? 0,
      bookedCount: totals?.bookedCount ?? 0,
      keptCount: totals?.keptCount ?? 0,
      isCurrent,
    };
  });

  return finalizeActivitySeries(points, 'week');
}

function finalizeActivitySeries(points: ActivityPoint[], unit: ActivityBucketKind): ActivitySeries {
  const totalFocusSeconds = points.reduce((sum, point) => sum + point.focusSeconds, 0);
  const totalBreakSeconds = points.reduce((sum, point) => sum + point.breakSeconds, 0);
  const avgFocusSeconds = points.length > 0 ? totalFocusSeconds / points.length : 0;

  let peakPoint: ActivityPoint | null = null;
  for (const point of points) {
    if (point.focusSeconds === 0 && point.breakSeconds === 0) continue;
    if (
      peakPoint === null ||
      point.focusSeconds > peakPoint.focusSeconds ||
      (point.focusSeconds === peakPoint.focusSeconds && point.breakSeconds > peakPoint.breakSeconds)
    ) {
      peakPoint = point;
    }
  }

  return {
    points,
    unit,
    totalFocusSeconds,
    totalBreakSeconds,
    avgFocusSeconds,
    peakPoint,
  };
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

  sessions: BookedSession[];
  kept: number;
}

const PARTS: ReadonlyArray<{ part: PartOfDay; label: string; hours: string; from: number }> = [
  { part: 'morning', label: 'Morning', hours: '5 to 12', from: 5 },
  { part: 'afternoon', label: 'Afternoon', hours: '12 to 18', from: 12 },
  { part: 'evening', label: 'Evening', hours: '18 to 22', from: 18 },
  { part: 'night', label: 'Night', hours: '22 to 5', from: 22 },
];

export function followThrough(
  sessions: readonly StudySession[],
  now: Date,
  days: number | null = RECENT_DAYS,
): PartOfDayRecord[] {
  const since = daysCutoffMs(days, now);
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

  return PARTS.findLast(({ from }) => hour >= from)?.part ?? 'night';
}

const MIN_FOR_PATTERN = 4;
const MIN_DIFFERENCE = 0.35;

export interface Pattern {
  best: PartOfDayRecord;
  worst: PartOfDayRecord;
}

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
  notebookId: string | null;
  name: string;
  seconds: number;
}

export function timeByNotebook(
  sessions: readonly StudySession[],
  notebooks: ReadonlyArray<{ id: string; name: string }>,
  now: Date,
  days: number | null = RECENT_DAYS,
): NotebookTime[] {
  const since = daysCutoffMs(days, now);
  const names = new Map(notebooks.map(({ id, name }) => [id, name]));
  const totals = new Map<string | null, NotebookTime>();
  for (const { notebookId, studiedSeconds, title, ...session } of sessions) {
    if (startOf({ ...session, notebookId, studiedSeconds, title }) < since) continue;
    if (studiedSeconds === 0) continue;

    const name =
      notebookId === null ? 'No notebook' : (names.get(notebookId) ?? 'Deleted notebook');
    const total = totals.get(notebookId) ?? { notebookId, name, seconds: 0 };
    totals.set(notebookId, { ...total, seconds: total.seconds + studiedSeconds });
  }
  return [...totals.values()].sort((a, b) => b.seconds - a.seconds);
}
