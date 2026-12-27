import type { StudyBreak, StudySession } from '@/services/persistence';
import { truncate } from '@/shared/lib/truncate';
import { addDays, dayKey, formatMonthDay, startOfDay } from './days';
import type { PartOfDay } from './insights';
import { STUDY_PLANS } from './plans';
import { isBooked, startOf, statusOf, type BookedSession } from './sessions';
import type {
  BreaksDigest,
  DataQuality,
  DayOfWeekBucket,
  HourBucket,
  PlanDigest,
  PreviousReportSummary,
  ReflectionEntry,
  StoredStudyReport,
  StudyAnalyticsDigest,
  StudyTotalsDigest,
  SubjectDigest,
  TimeOfDayBucket,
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

const WEEKDAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

const MIN_SESSION_SECONDS = 60;
const MAX_REFLECTIONS = 24;
const MAX_SUBJECTS = 24;
const MAX_PREVIOUS_REPORTS = 20;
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
      return start ? `${formatMonthDay(start)}, ${start.getFullYear()}` : fromDate;
    }
    if (start && end) {
      const startLabel =
        start.getFullYear() === end.getFullYear()
          ? formatMonthDay(start)
          : `${formatMonthDay(start)}, ${start.getFullYear()}`;
      return `${startLabel} to ${formatMonthDay(end)}, ${end.getFullYear()}`;
    }
    return `${fromDate} to ${toDate}`;
  }
  if (fromDate) {
    return `From ${start ? `${formatMonthDay(start)}, ${start.getFullYear()}` : fromDate}`;
  }
  return `Up to ${end ? `${formatMonthDay(end)}, ${end.getFullYear()}` : toDate}`;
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

  const totals = computeTotals(inRangeSessions, endedBooked, inRangeBreaks, toDate, now);
  const subjects = computeSubjects(inRangeSessions, notebookNames, nowMs);
  const timeOfDay = computeTimeOfDay(inRangeSessions, nowMs);
  const hours = computeHours(inRangeSessions, nowMs);
  const { bestHour, worstHour } = pickExtremeHours(hours);
  const daysOfWeek = computeDaysOfWeek(inRangeSessions, nowMs);
  const plans = computePlans(inRangeSessions, inRangeBreaks, nowMs);
  const breaksDigest = computeBreaks(inRangeBreaks, totals.focusMinutes);
  const reflections = computeReflections(inRangeSessions, notebookNames);
  const dataQuality = assessDataQuality(totals, breaksDigest);

  return {
    totals,
    subjects,
    timeOfDay,
    hours,
    bestHour,
    worstHour,
    daysOfWeek,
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
      id: entry.id,
      createdAt: entry.createdAt,
      rangeLabel: entry.rangeLabel,
      fromDate: entry.fromDate,
      toDate: entry.toDate,
      title: truncate(entry.report.title, 200),
      profileOverview: truncate(entry.report.profileOverview, 5000),
      strengths: entry.report.highlights
        .filter((item) => item.category === 'strength')
        .map((item) => truncate(item.title, 160))
        .slice(0, 12),
      warnings: entry.report.highlights
        .filter((item) => item.category === 'warning')
        .map((item) => truncate(item.title, 160))
        .slice(0, 12),
      focusMinutes: Math.max(0, entry.analytics.totals.focusMinutes),
      followThroughPct: entry.analytics.totals.followThroughPct,
    }));
}

function isEndedBooked(session: BookedSession, nowMs: number): boolean {
  const status = statusOf(session, nowMs);
  return status !== 'upcoming' && status !== 'running';
}

function computeTotals(
  sessions: readonly StudySession[],
  endedBooked: readonly BookedSession[],
  breaks: readonly StudyBreak[],
  toDate: string | null,
  now: Date,
): StudyTotalsDigest {
  const nowMs = now.getTime();
  const focusSeconds = sessions.reduce((sum, session) => sum + session.studiedSeconds, 0);
  const breakSeconds = breaks.reduce((sum, studyBreak) => sum + studyBreak.durationSeconds, 0);
  const focusMinutes = round1(focusSeconds / 60);
  const breakMinutes = round1(breakSeconds / 60);
  const totalSeconds = focusSeconds + breakSeconds;
  const focusSharePct = totalSeconds > 0 ? Math.round((focusSeconds / totalSeconds) * 100) : null;

  const studiedSessions = sessions.filter(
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

  const plannedSeconds = endedBooked.reduce((sum, session) => sum + session.plannedMinutes * 60, 0);
  const actualBookedSeconds = endedBooked.reduce((sum, session) => sum + session.studiedSeconds, 0);
  const plannedVsActualRatio =
    plannedSeconds > 0 ? round2(actualBookedSeconds / plannedSeconds) : null;

  const { activeDays, currentStreak, longestStreak } = computeStreaks(sessions, toDate, now);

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
    plannedVsActualRatio,
  };
}

function computeStreaks(
  sessions: readonly StudySession[],
  toDate: string | null,
  now: Date,
): { activeDays: number; currentStreak: number; longestStreak: number } {
  const byDay = new Map<string, number>();
  for (const session of sessions) {
    const key = dayKey(session.startsAt);
    byDay.set(key, (byDay.get(key) ?? 0) + session.studiedSeconds);
  }
  const active = new Set<string>();
  for (const [key, seconds] of byDay) {
    if (seconds >= MIN_SESSION_SECONDS) active.add(key);
  }
  if (active.size === 0) return { activeDays: 0, currentStreak: 0, longestStreak: 0 };

  const today = startOfDay(now);
  const anchor = toDate ? minDate(today, parseDayStart(toDate) ?? today) : today;
  let currentStreak = 0;
  let cursor = active.has(dayKey(anchor)) ? anchor : addDays(anchor, -1);
  while (active.has(dayKey(cursor))) {
    currentStreak += 1;
    cursor = addDays(cursor, -1);
  }

  const sorted = [...active].sort();
  let longestStreak = 0;
  let run = 0;
  let previous: Date | null = null;
  for (const key of sorted) {
    const current = new Date(`${key}T12:00:00`);
    if (previous && Math.round((current.getTime() - previous.getTime()) / 86_400_000) === 1) {
      run += 1;
    } else {
      run = 1;
    }
    longestStreak = Math.max(longestStreak, run);
    previous = current;
  }

  return { activeDays: active.size, currentStreak, longestStreak };
}

function computeSubjects(
  sessions: readonly StudySession[],
  notebookNames: ReadonlyMap<string, string>,
  nowMs: number,
): SubjectDigest[] {
  interface Accumulator {
    name: string;
    booked: number;
    kept: number;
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
      booked: 0,
      kept: 0,
      missed: 0,
      focusSeconds: 0,
      completionSum: 0,
      completionCount: 0,
      goalsReached: 0,
      goalsAnswered: 0,
    };
    entry.focusSeconds += session.studiedSeconds;
    if (isBooked(session) && isEndedBooked(session, nowMs)) {
      const status = statusOf(session, nowMs);
      entry.booked += 1;
      if (status === 'done') entry.kept += 1;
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

  return [...map.values()]
    .map((entry) => ({
      name: entry.name,
      booked: entry.booked,
      kept: entry.kept,
      missed: entry.missed,
      followThroughPct: entry.booked > 0 ? Math.round((entry.kept / entry.booked) * 100) : null,
      focusMinutes: round1(entry.focusSeconds / 60),
      avgCompletionPct:
        entry.completionCount > 0 ? Math.round(entry.completionSum / entry.completionCount) : null,
      goalReachPct:
        entry.goalsAnswered > 0
          ? Math.round((entry.goalsReached / entry.goalsAnswered) * 100)
          : null,
    }))
    .sort(
      (a, b) =>
        b.focusMinutes - a.focusMinutes || b.booked - a.booked || a.name.localeCompare(b.name),
    )
    .slice(0, MAX_SUBJECTS);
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
  const withBookings = hours.filter((bucket) => bucket.booked > 0);
  const repeatedBookings = withBookings.filter((bucket) => bucket.booked >= 2);
  const pool =
    repeatedBookings.length >= 2
      ? repeatedBookings
      : withBookings.length > 0
        ? withBookings
        : hours.filter((bucket) => bucket.focusMinutes > 0);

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

function computePlans(
  sessions: readonly StudySession[],
  breaks: readonly StudyBreak[],
  nowMs: number,
): PlanDigest[] {
  const planBySessionId = new Map(sessions.map((session) => [session.id, session.plan]));
  return STUDY_PLANS.map(({ id, name }) => {
    const matching = sessions.filter((session) => session.plan === id);
    const focusSeconds = matching.reduce((sum, session) => sum + session.studiedSeconds, 0);
    const endedBooked = matching
      .filter(isBooked)
      .filter((session) => isEndedBooked(session, nowMs));
    const kept = endedBooked.filter((session) => statusOf(session, nowMs) === 'done').length;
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
      count: matching.length,
      focusMinutes: round1(focusSeconds / 60),
      keptPct: endedBooked.length > 0 ? Math.round((kept / endedBooked.length) * 100) : null,
      avgCompletionPct:
        completionRates.length > 0
          ? Math.round(
              completionRates.reduce((sum, value) => sum + value, 0) / completionRates.length,
            )
          : null,
      breakAdherencePct:
        planBreaks.length > 0 ? Math.round((onTargetBreaks / planBreaks.length) * 100) : null,
    };
  });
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

  const breaksPerFocusHour = focusMinutes >= 30 ? round2(totalCount / (focusMinutes / 60)) : null;

  return {
    totalCount,
    totalMinutes,
    avgMinutes,
    plannedCount,
    midSessionCount,
    standaloneCount,
    onTargetPct: targeted.length > 0 ? Math.round((onTargetCount / targeted.length) * 100) : null,
    avgOverrunMinutes,
    breaksPerFocusHour,
  };
}

function computeReflections(
  sessions: readonly StudySession[],
  notebookNames: ReadonlyMap<string, string>,
): ReflectionEntry[] {
  return [...sessions]
    .filter((session) => session.goals.length > 0 || session.reviewedAt !== null)
    .sort((a, b) => startOf(b) - startOf(a))
    .slice(0, MAX_REFLECTIONS)
    .map((session) => ({
      date: dayKey(session.startsAt),
      subject: subjectName(session, notebookNames),
      title: truncate(session.title, 120),
      studiedMinutes: round1(session.studiedSeconds / 60),
      plannedMinutes: session.plannedMinutes,
      goals: session.goals.slice(0, 8).map((goal) => ({
        text: truncate(goal.text, MAX_GOAL_TEXT),
        isReached: goal.isReached,
        note: truncate(goal.note.trim(), MAX_NOTE_TEXT),
      })),
    }));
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
