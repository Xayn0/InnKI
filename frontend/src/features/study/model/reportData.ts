import type { StudyBreak, StudyPlanId, StudySession } from '@/services/persistence';
import { truncate } from '@/shared/lib/truncate';
import { addDays, dayKey, daysBetween, formatMonthDay, startOfDay } from './days';
import { activitySeriesInRange, type PartOfDay } from './insights';
import { STUDY_PLANS } from './plans';
import { isBooked, startOf, statusOf, type BookedSession } from './sessions';
import type {
  BreaksDigest,
  DataQuality,
  DayOfWeekBucket,
  DaySplitBucket,
  HourBucket,
  PlanDigest,
  PreviousReportSummary,
  ReflectionEntry,
  StoredStudyReport,
  StudyAnalyticsDigest,
  StudyTotalsDigest,
  SubjectDigest,
  SubjectPlanBucket,
  SubjectTimeBucket,
  TimeOfDayBucket,
  TrendSeriesDigest,
  WeekdayVsWeekendDigest,
} from './reportTypes';

export interface ReportRangeInput {
  fromDate: string | null;
  toDate: string | null;
}

export interface BuildDigestInput extends ReportRangeInput {
  sessions: readonly StudySession[];
  breaks: readonly StudyBreak[];
  notebooks: ReadonlyArray<{ id: string; name: string }>;
  now: Date;
}

const PARTS: ReadonlyArray<{ part: PartOfDay; label: string; hours: string; from: number }> = [
  { part: 'morning', label: 'Morning', hours: '5 to 12', from: 5 },
  { part: 'afternoon', label: 'Afternoon', hours: '12 to 18', from: 12 },
  { part: 'evening', label: 'Evening', hours: '18 to 22', from: 18 },
  { part: 'night', label: 'Night', hours: '22 to 5', from: 22 },
];

const PART_LABEL_BY_ID = new Map<PartOfDay, string>(PARTS.map(({ part, label }) => [part, label]));
const PLAN_LABEL_BY_ID = new Map<StudyPlanId, string>(
  STUDY_PLANS.map(({ id, name }) => [id, name]),
);

const WEEKDAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

const MIN_SESSION_SECONDS = 60;
const MIN_EXTREME_HOUR_SAMPLES = 2;
const MIN_MATRIX_SAMPLES = 2;
const MAX_MATRIX_SUBJECTS = 8;
const MAX_MATRIX_ENTRIES = 24;
const MAX_REFLECTIONS = 24;
const MAX_SUBJECTS = 24;
const MAX_PREVIOUS_REPORTS = 5;
const MAX_PREVIOUS_OVERVIEW_CHARS = 400;
const MAX_PREVIOUS_HIGHLIGHT_ITEMS = 5;
const MAX_GOAL_TEXT = 200;
const MAX_NOTE_TEXT = 240;

export function filterSessionsInRange(
  sessions: readonly StudySession[],
  { fromDate, toDate }: ReportRangeInput,
  now: Date,
): StudySession[] {
  const nowMs = now.getTime();
  return sessions.filter((session) => {
    const startMs = startOf(session);
    if (startMs > nowMs) return false;
    const key = dayKey(session.startsAt);
    if (fromDate && key < fromDate) return false;
    if (toDate && key > toDate) return false;
    return true;
  });
}

export function filterBreaksInRange(
  breaks: readonly StudyBreak[],
  { fromDate, toDate }: ReportRangeInput,
  now: Date,
): StudyBreak[] {
  const nowMs = now.getTime();
  return breaks.filter((studyBreak) => {
    const startMs = new Date(studyBreak.startsAt).getTime();
    if (startMs > nowMs) return false;
    const key = dayKey(studyBreak.startsAt);
    if (fromDate && key < fromDate) return false;
    if (toDate && key > toDate) return false;
    return true;
  });
}

export function formatRangeLabel({ fromDate, toDate }: ReportRangeInput): string {
  if (!fromDate && !toDate) return 'All sessions';
  const start = fromDate ? parseDayStart(fromDate) : null;
  const end = toDate ? parseDayStart(toDate) : null;
  if (fromDate && toDate) {
    if (fromDate === toDate) {
      return start ? formatShortDate(start) : fromDate;
    }
    if (start && end) {
      const startLabel =
        start.getFullYear() === end.getFullYear() ? formatMonthDay(start) : formatShortDate(start);
      return `${startLabel} to ${formatShortDate(end)}`;
    }
    return `${fromDate} to ${toDate}`;
  }
  if (fromDate) {
    return `From ${start ? formatShortDate(start) : fromDate}`;
  }
  return `Up to ${end ? formatShortDate(end) : toDate}`;
}

export function buildStudyAnalyticsDigest({
  sessions,
  breaks,
  notebooks,
  fromDate,
  toDate,
  now,
}: BuildDigestInput): StudyAnalyticsDigest {
  const inRangeSessions = filterSessionsInRange(sessions, { fromDate, toDate }, now);
  const inRangeBreaks = filterBreaksInRange(breaks, { fromDate, toDate }, now);
  const nowMs = now.getTime();
  const endedBooked = inRangeSessions
    .filter(isBooked)
    .filter((session) => isEndedBooked(session, nowMs));
  const notebookNames = new Map(notebooks.map(({ id, name }) => [id, name]));

  const bounds = resolveRangeBounds(inRangeSessions, inRangeBreaks, fromDate, toDate, now);
  const rangeCalendarDays =
    bounds === null ? 0 : Math.max(0, daysBetween(bounds.startDay, bounds.endDay) + 1);

  const totals = computeTotals(inRangeSessions, sessions, endedBooked, inRangeBreaks, toDate, now);
  const trendSeries = computeTrendSeries(inRangeSessions, inRangeBreaks, bounds, now);
  const subjectRows = computeSubjectRows(inRangeSessions, notebookNames, nowMs);
  const subjects = subjectRows.map(({ digest }) => digest);
  const topSubjectKeys = new Set(subjectRows.slice(0, MAX_MATRIX_SUBJECTS).map(({ key }) => key));
  const subjectTimeMatrix = computeSubjectTimeMatrix(
    inRangeSessions,
    notebookNames,
    topSubjectKeys,
    nowMs,
  );
  const subjectPlanMatrix = computeSubjectPlanMatrix(
    inRangeSessions,
    notebookNames,
    topSubjectKeys,
    nowMs,
  );
  const timeOfDay = computeTimeOfDay(inRangeSessions, nowMs);
  const hours = computeHours(inRangeSessions, nowMs);
  const { bestHour, worstHour } = pickExtremeHours(hours);
  const daysOfWeek = computeDaysOfWeek(inRangeSessions, nowMs);
  const weekdayVsWeekend = computeWeekdayVsWeekend(inRangeSessions, nowMs);
  const plans = computePlans(inRangeSessions, inRangeBreaks, nowMs);
  const breaksDigest = computeBreaks(inRangeBreaks, totals.focusMinutes);
  const reflections = computeReflections(inRangeSessions, notebookNames);
  const dataQuality = assessDataQuality(totals, breaksDigest);

  return {
    rangeCalendarDays,
    totals,
    trendSeries,
    subjects,
    subjectTimeMatrix,
    subjectPlanMatrix,
    timeOfDay,
    hours,
    bestHour,
    worstHour,
    daysOfWeek,
    weekdayVsWeekend,
    plans,
    breaks: breaksDigest,
    reflections,
    dataQuality,
  };
}

export function summarizePreviousReports(
  reports: readonly StoredStudyReport[],
): PreviousReportSummary[] {
  return [...reports]
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, MAX_PREVIOUS_REPORTS)
    .map((entry) => ({
      createdAt: formatShortDateIso(entry.createdAt),
      rangeLabel: entry.rangeLabel,
      title: truncate(entry.report.title, 200),
      profileOverview: truncate(entry.report.profileOverview, MAX_PREVIOUS_OVERVIEW_CHARS),
      strengths: entry.report.highlights
        .filter((item) => item.category === 'strength')
        .map((item) => truncate(item.title, 160))
        .slice(0, MAX_PREVIOUS_HIGHLIGHT_ITEMS),
      warnings: entry.report.highlights
        .filter((item) => item.category === 'warning')
        .map((item) => truncate(item.title, 160))
        .slice(0, MAX_PREVIOUS_HIGHLIGHT_ITEMS),
      focusMinutes: Math.max(0, entry.analytics.totals.focusMinutes),
      followThroughPct: entry.analytics.totals.followThroughPct,
    }));
}

function isEndedBooked(session: BookedSession, nowMs: number): boolean {
  const status = statusOf(session, nowMs);
  return status !== 'upcoming' && status !== 'running';
}

function resolveRangeBounds(
  sessions: readonly StudySession[],
  breaks: readonly StudyBreak[],
  fromDate: string | null,
  toDate: string | null,
  now: Date,
): { startDay: Date; endDay: Date } | null {
  const today = startOfDay(now);
  const parsedTo = toDate ? parseDayStart(toDate) : null;
  const endDay = parsedTo ? minDate(today, parsedTo) : today;

  if (fromDate) {
    const parsedFrom = parseDayStart(fromDate);
    if (!parsedFrom || parsedFrom.getTime() > endDay.getTime()) return null;
    return { startDay: parsedFrom, endDay };
  }

  let earliestMs = Infinity;
  for (const session of sessions) {
    earliestMs = Math.min(earliestMs, startOf(session));
  }
  for (const studyBreak of breaks) {
    earliestMs = Math.min(earliestMs, new Date(studyBreak.startsAt).getTime());
  }
  if (!Number.isFinite(earliestMs)) return null;
  const earliestDay = startOfDay(new Date(earliestMs));
  if (earliestDay.getTime() > endDay.getTime()) return null;
  return { startDay: earliestDay, endDay };
}

const MAX_TREND_WEEKLY_BUCKETS = 104;

function computeTrendSeries(
  sessions: readonly StudySession[],
  breaks: readonly StudyBreak[],
  bounds: { startDay: Date; endDay: Date } | null,
  now: Date,
): TrendSeriesDigest {
  if (bounds === null || (sessions.length === 0 && breaks.length === 0)) {
    return { unit: 'day', points: [] };
  }
  const spanDays = daysBetween(bounds.startDay, bounds.endDay) + 1;
  const series = activitySeriesInRange(
    sessions,
    breaks,
    bounds.startDay,
    bounds.endDay,
    now,
    24,
    MAX_TREND_WEEKLY_BUCKETS,
  );
  const totalWeeks = Math.ceil(spanDays / 7);
  const truncated = series.unit === 'week' && totalWeeks > MAX_TREND_WEEKLY_BUCKETS;
  return {
    unit: series.unit,
    ...(truncated ? { truncated: true } : {}),
    points: series.points.map((point) => {
      const parsed = parseDayStart(point.key);
      return {
        label: parsed ? formatMonthDay(parsed) : point.axisLabel,
        focusMinutes: round1(point.focusSeconds / 60),
        breakMinutes: round1(point.breakSeconds / 60),
        sessionCount: point.sessionCount,
        booked: point.bookedCount,
        kept: point.keptCount,
        followThroughPct:
          point.bookedCount > 0 ? Math.round((point.keptCount / point.bookedCount) * 100) : null,
      };
    }),
  };
}

function computeTotals(
  inRangeSessions: readonly StudySession[],
  allSessions: readonly StudySession[],
  endedBooked: readonly BookedSession[],
  breaks: readonly StudyBreak[],
  toDate: string | null,
  now: Date,
): StudyTotalsDigest {
  const nowMs = now.getTime();
  const focusSeconds = inRangeSessions.reduce((sum, session) => sum + session.studiedSeconds, 0);
  const breakSeconds = breaks.reduce((sum, studyBreak) => sum + studyBreak.durationSeconds, 0);
  const focusMinutes = round1(focusSeconds / 60);
  const breakMinutes = round1(breakSeconds / 60);
  const totalSeconds = focusSeconds + breakSeconds;
  const focusSharePct = totalSeconds > 0 ? Math.round((focusSeconds / totalSeconds) * 100) : null;

  const studiedSessions = inRangeSessions.filter(
    (session) => session.studiedSeconds >= MIN_SESSION_SECONDS,
  );
  const sessionCount = studiedSessions.length;
  const bookedCount = endedBooked.length;
  const keptCount = endedBooked.filter((session) => statusOf(session, nowMs) === 'done').length;
  const missedCount = endedBooked.filter((session) => statusOf(session, nowMs) === 'missed').length;
  const partlyCount = endedBooked.filter((session) => statusOf(session, nowMs) === 'partly').length;
  const followThroughPct = bookedCount > 0 ? Math.round((keptCount / bookedCount) * 100) : null;
  const avgSessionMinutes =
    sessionCount > 0
      ? round1(
          studiedSessions.reduce((sum, session) => sum + session.studiedSeconds, 0) /
            60 /
            sessionCount,
        )
      : 0;
  const medianSessionMinutes = computeMedianMinutes(studiedSessions);

  const plannedSeconds = endedBooked.reduce((sum, session) => sum + session.plannedMinutes * 60, 0);
  const actualBookedSeconds = endedBooked.reduce((sum, session) => sum + session.studiedSeconds, 0);
  const plannedVsActualRatio =
    plannedSeconds > 0 ? round2(actualBookedSeconds / plannedSeconds) : null;

  const { activeDays, currentStreak, longestStreak } = computeStreaks(
    inRangeSessions,
    allSessions,
    toDate,
    now,
  );

  return {
    focusMinutes,
    breakMinutes,
    focusSharePct,
    activeDays,
    currentStreak,
    longestStreak,
    sessionCount,
    bookedCount,
    keptCount,
    missedCount,
    partlyCount,
    followThroughPct,
    avgSessionMinutes,
    medianSessionMinutes,
    plannedVsActualRatio,
  };
}

function computeMedianMinutes(studiedSessions: readonly StudySession[]): number {
  if (studiedSessions.length === 0) return 0;
  const sorted = studiedSessions.map((session) => session.studiedSeconds).sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const medianSeconds =
    sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
  return round1(medianSeconds / 60);
}

function activeDayKeys(sessions: readonly StudySession[]): Set<string> {
  const byDay = new Map<string, number>();
  for (const session of sessions) {
    const key = dayKey(session.startsAt);
    byDay.set(key, (byDay.get(key) ?? 0) + session.studiedSeconds);
  }
  const active = new Set<string>();
  for (const [key, seconds] of byDay) {
    if (seconds >= MIN_SESSION_SECONDS) active.add(key);
  }
  return active;
}

function computeStreaks(
  inRangeSessions: readonly StudySession[],
  allSessions: readonly StudySession[],
  toDate: string | null,
  now: Date,
): { activeDays: number; currentStreak: number; longestStreak: number } {
  const activeInRange = activeDayKeys(inRangeSessions);
  const today = startOfDay(now);
  const anchor = toDate ? minDate(today, parseDayStart(toDate) ?? today) : today;
  const anchorKey = dayKey(anchor);
  const nowMs = now.getTime();

  const historyUpToAnchor = allSessions.filter(
    (session) => startOf(session) <= nowMs && dayKey(session.startsAt) <= anchorKey,
  );
  const activeHistory = activeDayKeys(historyUpToAnchor);

  let currentStreak = 0;
  if (activeHistory.size > 0) {
    let cursor = activeHistory.has(anchorKey) ? anchor : addDays(anchor, -1);
    while (activeHistory.has(dayKey(cursor))) {
      currentStreak += 1;
      cursor = addDays(cursor, -1);
    }
  }

  let inRangeLongest = 0;
  if (activeInRange.size > 0) {
    const sorted = [...activeInRange].sort();
    let run = 0;
    let previous: Date | null = null;
    for (const key of sorted) {
      const current = parseDayStart(key);
      if (!current) continue;
      if (previous && daysBetween(previous, current) === 1) {
        run += 1;
      } else {
        run = 1;
      }
      inRangeLongest = Math.max(inRangeLongest, run);
      previous = current;
    }
  }

  const longestStreak = Math.max(inRangeLongest, currentStreak);
  return { activeDays: activeInRange.size, currentStreak, longestStreak };
}

function subjectKey(session: StudySession, notebookNames: ReadonlyMap<string, string>): string {
  const name = subjectName(session, notebookNames);
  return session.notebookId ?? `title:${name.toLowerCase()}`;
}

function computeSubjectRows(
  sessions: readonly StudySession[],
  notebookNames: ReadonlyMap<string, string>,
  nowMs: number,
): Array<{ key: string; digest: SubjectDigest }> {
  interface Accumulator {
    name: string;
    sessionCount: number;
    booked: number;
    kept: number;
    partly: number;
    missed: number;
    focusSeconds: number;
    completionSum: number;
    completionCount: number;
    goalsReached: number;
    goalsAnswered: number;
  }

  const map = new Map<string, Accumulator>();
  for (const session of sessions) {
    const name = subjectName(session, notebookNames);
    const key = session.notebookId ?? `title:${name.toLowerCase()}`;
    const entry = map.get(key) ?? {
      name,
      sessionCount: 0,
      booked: 0,
      kept: 0,
      partly: 0,
      missed: 0,
      focusSeconds: 0,
      completionSum: 0,
      completionCount: 0,
      goalsReached: 0,
      goalsAnswered: 0,
    };
    entry.focusSeconds += session.studiedSeconds;
    if (session.studiedSeconds >= MIN_SESSION_SECONDS) entry.sessionCount += 1;
    if (isBooked(session) && isEndedBooked(session, nowMs)) {
      const status = statusOf(session, nowMs);
      entry.booked += 1;
      if (status === 'done') entry.kept += 1;
      if (status === 'partly') entry.partly += 1;
      if (status === 'missed') entry.missed += 1;
      if (session.plannedMinutes > 0) {
        entry.completionSum += Math.min(
          200,
          (session.studiedSeconds / (session.plannedMinutes * 60)) * 100,
        );
        entry.completionCount += 1;
      }
    }
    for (const goal of session.goals) {
      if (goal.isReached !== null) {
        entry.goalsAnswered += 1;
        if (goal.isReached) entry.goalsReached += 1;
      }
    }
    map.set(key, entry);
  }

  return [...map.entries()]
    .map(([key, entry]) => ({
      key,
      digest: {
        name: entry.name,
        sessionCount: entry.sessionCount,
        booked: entry.booked,
        kept: entry.kept,
        partly: entry.partly,
        missed: entry.missed,
        followThroughPct: entry.booked > 0 ? Math.round((entry.kept / entry.booked) * 100) : null,
        focusMinutes: round1(entry.focusSeconds / 60),
        avgCompletionPct:
          entry.completionCount > 0
            ? Math.round(entry.completionSum / entry.completionCount)
            : null,
        completionSampleCount: entry.completionCount,
        goalReachPct:
          entry.goalsAnswered > 0
            ? Math.round((entry.goalsReached / entry.goalsAnswered) * 100)
            : null,
        goalsAnswered: entry.goalsAnswered,
      },
    }))
    .sort(
      (a, b) =>
        b.digest.focusMinutes - a.digest.focusMinutes ||
        b.digest.booked - a.digest.booked ||
        a.digest.name.localeCompare(b.digest.name),
    )
    .slice(0, MAX_SUBJECTS);
}

function computeSubjectTimeMatrix(
  sessions: readonly StudySession[],
  notebookNames: ReadonlyMap<string, string>,
  topSubjects: ReadonlySet<string>,
  nowMs: number,
): SubjectTimeBucket[] {
  interface Cell {
    subject: string;
    part: PartOfDay;
    evidenceCount: number;
    sessionCount: number;
    booked: number;
    kept: number;
    focusSeconds: number;
  }

  const map = new Map<string, Cell>();
  for (const session of sessions) {
    const subject = subjectName(session, notebookNames);
    const subjKey = subjectKey(session, notebookNames);
    if (!topSubjects.has(subjKey)) continue;
    const part = partOfHour(new Date(session.startsAt).getHours());
    const key = `${subjKey}::${part}`;
    const cell = map.get(key) ?? {
      subject,
      part,
      evidenceCount: 0,
      sessionCount: 0,
      booked: 0,
      kept: 0,
      focusSeconds: 0,
    };
    const studied = session.studiedSeconds >= MIN_SESSION_SECONDS;
    const ended = isBooked(session) && isEndedBooked(session, nowMs);
    if (studied || ended) cell.evidenceCount += 1;
    if (studied) cell.sessionCount += 1;
    cell.focusSeconds += session.studiedSeconds;
    if (ended) {
      cell.booked += 1;
      if (statusOf(session, nowMs) === 'done') cell.kept += 1;
    }
    map.set(key, cell);
  }

  return [...map.values()]
    .filter((cell) => cell.evidenceCount >= MIN_MATRIX_SAMPLES)
    .map((cell) => ({
      subject: cell.subject,
      part: cell.part,
      label: PART_LABEL_BY_ID.get(cell.part) ?? cell.part,
      sessionCount: cell.sessionCount,
      booked: cell.booked,
      kept: cell.kept,
      followThroughPct: cell.booked > 0 ? Math.round((cell.kept / cell.booked) * 100) : null,
      focusMinutes: round1(cell.focusSeconds / 60),
    }))
    .sort(
      (a, b) =>
        b.focusMinutes - a.focusMinutes ||
        b.booked - a.booked ||
        a.subject.localeCompare(b.subject) ||
        a.part.localeCompare(b.part),
    )
    .slice(0, MAX_MATRIX_ENTRIES);
}

function computeSubjectPlanMatrix(
  sessions: readonly StudySession[],
  notebookNames: ReadonlyMap<string, string>,
  topSubjects: ReadonlySet<string>,
  nowMs: number,
): SubjectPlanBucket[] {
  interface Cell {
    subject: string;
    plan: StudyPlanId;
    evidenceCount: number;
    sessionCount: number;
    booked: number;
    kept: number;
    focusSeconds: number;
    completionSum: number;
    completionCount: number;
  }

  const map = new Map<string, Cell>();
  for (const session of sessions) {
    const subject = subjectName(session, notebookNames);
    const subjKey = subjectKey(session, notebookNames);
    if (!topSubjects.has(subjKey)) continue;
    const plan = session.plan;
    const key = `${subjKey}::${plan}`;
    const cell = map.get(key) ?? {
      subject,
      plan,
      evidenceCount: 0,
      sessionCount: 0,
      booked: 0,
      kept: 0,
      focusSeconds: 0,
      completionSum: 0,
      completionCount: 0,
    };
    const studied = session.studiedSeconds >= MIN_SESSION_SECONDS;
    const ended = isBooked(session) && isEndedBooked(session, nowMs);
    if (studied || ended) cell.evidenceCount += 1;
    if (studied) cell.sessionCount += 1;
    cell.focusSeconds += session.studiedSeconds;
    if (ended) {
      cell.booked += 1;
      if (statusOf(session, nowMs) === 'done') cell.kept += 1;
      if (session.plannedMinutes > 0) {
        cell.completionSum += Math.min(
          200,
          (session.studiedSeconds / (session.plannedMinutes * 60)) * 100,
        );
        cell.completionCount += 1;
      }
    }
    map.set(key, cell);
  }

  return [...map.values()]
    .filter((cell) => cell.evidenceCount >= MIN_MATRIX_SAMPLES)
    .map((cell) => ({
      subject: cell.subject,
      plan: cell.plan,
      planLabel: PLAN_LABEL_BY_ID.get(cell.plan) ?? cell.plan,
      sessionCount: cell.sessionCount,
      booked: cell.booked,
      kept: cell.kept,
      followThroughPct: cell.booked > 0 ? Math.round((cell.kept / cell.booked) * 100) : null,
      focusMinutes: round1(cell.focusSeconds / 60),
      avgCompletionPct:
        cell.completionCount > 0 ? Math.round(cell.completionSum / cell.completionCount) : null,
    }))
    .sort(
      (a, b) =>
        b.focusMinutes - a.focusMinutes ||
        b.booked - a.booked ||
        a.subject.localeCompare(b.subject) ||
        a.plan.localeCompare(b.plan),
    )
    .slice(0, MAX_MATRIX_ENTRIES);
}

function computeTimeOfDay(sessions: readonly StudySession[], nowMs: number): TimeOfDayBucket[] {
  return PARTS.map(({ part, label, hours }) => {
    const matching = sessions.filter(
      (session) => partOfHour(new Date(session.startsAt).getHours()) === part,
    );
    const focusSeconds = matching.reduce((sum, session) => sum + session.studiedSeconds, 0);
    const sessionCount = matching.filter(
      (session) => session.studiedSeconds >= MIN_SESSION_SECONDS,
    ).length;
    const endedBooked = matching
      .filter(isBooked)
      .filter((session) => isEndedBooked(session, nowMs));
    const kept = endedBooked.filter((session) => statusOf(session, nowMs) === 'done').length;
    return {
      part,
      label,
      hours,
      focusMinutes: round1(focusSeconds / 60),
      sessionCount,
      booked: endedBooked.length,
      kept,
      followThroughPct:
        endedBooked.length > 0 ? Math.round((kept / endedBooked.length) * 100) : null,
    };
  });
}

function computeHours(sessions: readonly StudySession[], nowMs: number): HourBucket[] {
  const buckets = new Map<
    number,
    { focusSeconds: number; sessionCount: number; booked: number; kept: number }
  >();
  for (const session of sessions) {
    const hour = new Date(session.startsAt).getHours();
    const entry = buckets.get(hour) ?? { focusSeconds: 0, sessionCount: 0, booked: 0, kept: 0 };
    entry.focusSeconds += session.studiedSeconds;
    if (session.studiedSeconds >= MIN_SESSION_SECONDS) entry.sessionCount += 1;
    if (isBooked(session) && isEndedBooked(session, nowMs)) {
      entry.booked += 1;
      if (statusOf(session, nowMs) === 'done') entry.kept += 1;
    }
    buckets.set(hour, entry);
  }

  return [...buckets.entries()]
    .sort(([a], [b]) => a - b)
    .map(([hour, entry]) => ({
      hour,
      label: formatHourLabel(hour),
      focusMinutes: round1(entry.focusSeconds / 60),
      sessionCount: entry.sessionCount,
      booked: entry.booked,
      kept: entry.kept,
      followThroughPct: entry.booked > 0 ? Math.round((entry.kept / entry.booked) * 100) : null,
    }));
}

function pickExtremeHours(hours: readonly HourBucket[]): {
  bestHour: HourBucket | null;
  worstHour: HourBucket | null;
} {
  const repeatedBookings = hours.filter((bucket) => bucket.booked >= MIN_EXTREME_HOUR_SAMPLES);
  const repeatedSessions = hours.filter(
    (bucket) => bucket.sessionCount >= MIN_EXTREME_HOUR_SAMPLES,
  );
  const pool = repeatedBookings.length > 0 ? repeatedBookings : repeatedSessions;

  if (pool.length === 0) return { bestHour: null, worstHour: null };

  const ranked = [...pool].sort((a, b) => {
    const rateA = a.followThroughPct ?? -1;
    const rateB = b.followThroughPct ?? -1;
    if (rateB !== rateA) return rateB - rateA;
    if (b.focusMinutes !== a.focusMinutes) return b.focusMinutes - a.focusMinutes;
    return a.hour - b.hour;
  });

  const bestHour = ranked[0] ?? null;
  const candidateWorst = ranked.at(-1) ?? null;
  const worstHour =
    bestHour && candidateWorst && candidateWorst.hour !== bestHour.hour ? candidateWorst : null;
  return { bestHour, worstHour };
}

function computeDaysOfWeek(sessions: readonly StudySession[], nowMs: number): DayOfWeekBucket[] {
  return WEEKDAY_LABELS.map((label, dayIndex) => {
    const matching = sessions.filter(
      (session) => mondayIndex(new Date(session.startsAt)) === dayIndex,
    );
    const focusSeconds = matching.reduce((sum, session) => sum + session.studiedSeconds, 0);
    const sessionCount = matching.filter(
      (session) => session.studiedSeconds >= MIN_SESSION_SECONDS,
    ).length;
    const endedBooked = matching
      .filter(isBooked)
      .filter((session) => isEndedBooked(session, nowMs));
    const kept = endedBooked.filter((session) => statusOf(session, nowMs) === 'done').length;
    return {
      dayIndex,
      label,
      focusMinutes: round1(focusSeconds / 60),
      sessionCount,
      booked: endedBooked.length,
      kept,
      followThroughPct:
        endedBooked.length > 0 ? Math.round((kept / endedBooked.length) * 100) : null,
    };
  });
}

function computeDaySplitBucket(sessions: readonly StudySession[], nowMs: number): DaySplitBucket {
  const focusSeconds = sessions.reduce((sum, session) => sum + session.studiedSeconds, 0);
  const sessionCount = sessions.filter(
    (session) => session.studiedSeconds >= MIN_SESSION_SECONDS,
  ).length;
  const endedBooked = sessions.filter(isBooked).filter((session) => isEndedBooked(session, nowMs));
  const kept = endedBooked.filter((session) => statusOf(session, nowMs) === 'done').length;
  return {
    focusMinutes: round1(focusSeconds / 60),
    sessionCount,
    booked: endedBooked.length,
    kept,
    followThroughPct: endedBooked.length > 0 ? Math.round((kept / endedBooked.length) * 100) : null,
    activeDays: activeDayKeys(sessions).size,
  };
}

function computeWeekdayVsWeekend(
  sessions: readonly StudySession[],
  nowMs: number,
): WeekdayVsWeekendDigest {
  const weekdaySessions = sessions.filter((session) => mondayIndex(new Date(session.startsAt)) < 5);
  const weekendSessions = sessions.filter(
    (session) => mondayIndex(new Date(session.startsAt)) >= 5,
  );
  return {
    weekday: computeDaySplitBucket(weekdaySessions, nowMs),
    weekend: computeDaySplitBucket(weekendSessions, nowMs),
  };
}

function computePlans(
  sessions: readonly StudySession[],
  breaks: readonly StudyBreak[],
  nowMs: number,
): PlanDigest[] {
  const planBySessionId = new Map(sessions.map((session) => [session.id, session.plan]));
  return STUDY_PLANS.map(({ id, name }) => {
    const matching = sessions.filter((session) => session.plan === id);
    const focusSeconds = matching.reduce((sum, session) => sum + session.studiedSeconds, 0);
    const sessionCount = matching.filter(
      (session) => session.studiedSeconds >= MIN_SESSION_SECONDS,
    ).length;
    const endedBooked = matching
      .filter(isBooked)
      .filter((session) => isEndedBooked(session, nowMs));
    const keptCount = endedBooked.filter((session) => statusOf(session, nowMs) === 'done').length;
    const completionRates = endedBooked
      .filter((session) => session.plannedMinutes > 0)
      .map((session) =>
        Math.min(200, (session.studiedSeconds / (session.plannedMinutes * 60)) * 100),
      );
    const planBreaks = breaks.filter(
      (studyBreak) =>
        studyBreak.sessionId !== null &&
        planBySessionId.get(studyBreak.sessionId) === id &&
        studyBreak.targetSeconds !== null &&
        studyBreak.targetSeconds > 0,
    );
    const onTargetBreaks = planBreaks.filter(
      (studyBreak) => studyBreak.durationSeconds <= (studyBreak.targetSeconds ?? 0),
    ).length;

    return {
      plan: id,
      label: name,
      sessionCount,
      bookedCount: endedBooked.length,
      keptCount,
      focusMinutes: round1(focusSeconds / 60),
      keptPct: endedBooked.length > 0 ? Math.round((keptCount / endedBooked.length) * 100) : null,
      avgCompletionPct:
        completionRates.length > 0
          ? Math.round(
              completionRates.reduce((sum, value) => sum + value, 0) / completionRates.length,
            )
          : null,
      breakAdherencePct:
        planBreaks.length > 0 ? Math.round((onTargetBreaks / planBreaks.length) * 100) : null,
      targetedBreakCount: planBreaks.length,
    };
  }).filter(
    (entry) =>
      entry.sessionCount > 0 ||
      entry.bookedCount > 0 ||
      entry.focusMinutes > 0 ||
      entry.targetedBreakCount > 0,
  );
}

function computeBreaks(breaks: readonly StudyBreak[], focusMinutes: number): BreaksDigest {
  const totalCount = breaks.length;
  const totalSeconds = breaks.reduce((sum, studyBreak) => sum + studyBreak.durationSeconds, 0);
  const totalMinutes = round1(totalSeconds / 60);
  const avgMinutes = totalCount > 0 ? round1(totalMinutes / totalCount) : 0;
  const plannedCount = breaks.filter((studyBreak) => studyBreak.kind === 'planned').length;
  const midSessionCount = breaks.filter((studyBreak) => studyBreak.kind === 'mid-session').length;
  const standaloneCount = breaks.filter((studyBreak) => studyBreak.kind === 'standalone').length;

  const targeted = breaks.filter(
    (studyBreak) => studyBreak.targetSeconds !== null && studyBreak.targetSeconds > 0,
  );
  const onTargetCount = targeted.filter(
    (studyBreak) => studyBreak.durationSeconds <= (studyBreak.targetSeconds ?? 0),
  ).length;
  const overruns = targeted
    .map((studyBreak) => studyBreak.durationSeconds - (studyBreak.targetSeconds ?? 0))
    .filter((delta) => delta > 0);
  const avgOverrunMinutes =
    targeted.length === 0
      ? null
      : overruns.length === 0
        ? 0
        : round1(overruns.reduce((sum, value) => sum + value, 0) / 60 / overruns.length);
  const maxOverrunMinutes =
    targeted.length === 0 ? null : overruns.length === 0 ? 0 : round1(Math.max(...overruns) / 60);

  const breaksPerFocusHour = focusMinutes >= 30 ? round2(totalCount / (focusMinutes / 60)) : null;

  return {
    totalCount,
    totalMinutes,
    avgMinutes,
    plannedCount,
    midSessionCount,
    standaloneCount,
    targetedCount: targeted.length,
    overrunCount: overruns.length,
    onTargetPct: targeted.length > 0 ? Math.round((onTargetCount / targeted.length) * 100) : null,
    avgOverrunMinutes,
    maxOverrunMinutes,
    breaksPerFocusHour,
  };
}

function computeReflections(
  sessions: readonly StudySession[],
  notebookNames: ReadonlyMap<string, string>,
): ReflectionEntry[] {
  const entries: ReflectionEntry[] = [];
  const sorted = [...sessions].sort((a, b) => startOf(b) - startOf(a));
  for (const session of sorted) {
    const goals = session.goals
      .map((goal) => ({
        text: truncate(goal.text.trim(), MAX_GOAL_TEXT),
        isReached: goal.isReached,
        note: truncate(goal.note.trim(), MAX_NOTE_TEXT),
      }))
      .filter((goal) => goal.text.length > 0 || goal.note.length > 0 || goal.isReached !== null)
      .slice(0, 8);
    if (goals.length === 0) continue;

    const parsed = new Date(session.startsAt);
    entries.push({
      date: Number.isNaN(parsed.getTime()) ? '' : formatMonthDay(parsed),
      subject: subjectName(session, notebookNames),
      title: truncate(session.title, 120),
      studiedMinutes: round1(session.studiedSeconds / 60),
      plannedMinutes: session.plannedMinutes,
      goals,
    });
    if (entries.length >= MAX_REFLECTIONS) break;
  }
  return entries;
}

function assessDataQuality(totals: StudyTotalsDigest, breaks: BreaksDigest): DataQuality {
  const totalEvidenceSessions = Math.max(totals.sessionCount, totals.bookedCount);
  if (totalEvidenceSessions === 0 && totals.focusMinutes === 0 && breaks.totalCount === 0) {
    return 'empty';
  }
  if (totalEvidenceSessions < 4 || totals.activeDays < 2 || totals.focusMinutes < 45) {
    return 'sparse';
  }
  if (totalEvidenceSessions < 12 || totals.activeDays < 5 || totals.focusMinutes < 240) {
    return 'moderate';
  }
  return 'rich';
}

function subjectName(session: StudySession, notebookNames: ReadonlyMap<string, string>): string {
  if (session.notebookId !== null) {
    return notebookNames.get(session.notebookId) ?? (session.title.trim() || 'Untitled');
  }
  return session.title.trim() || 'No notebook';
}

function partOfHour(hour: number): PartOfDay {
  return PARTS.findLast(({ from }) => hour >= from)?.part ?? 'night';
}

function formatHourLabel(hour: number): string {
  return `${String(hour).padStart(2, '0')}:00`;
}

function formatShortDate(date: Date): string {
  return `${formatMonthDay(date)}, ${date.getFullYear()}`;
}

function formatShortDateIso(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return formatShortDate(date);
}

function mondayIndex(date: Date): number {
  return (date.getDay() + 6) % 7;
}

function parseDayStart(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(`${value}T00:00:00`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function minDate(a: Date, b: Date): Date {
  return a.getTime() <= b.getTime() ? a : b;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
