/**
 * What the dashboard says about somebody's studying. Only what can change what they do next: how much,
 * on what, and at which time of the day they keep what they booked.
 */
import type { StudySession } from '@/services/persistence';
import { addDays, startOfWeek } from './days';
import { isBooked, startOf, statusOf, type BookedSession } from './sessions';

/** Habits change, so older sessions say little about the present ones. */
export const RECENT_DAYS = 30;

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
export function followThrough(sessions: readonly StudySession[], now: Date): PartOfDayRecord[] {
  const since = addDays(now, -RECENT_DAYS).getTime();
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

/** Where the time of the last weeks went, most first. */
export function timeByNotebook(
  sessions: readonly StudySession[],
  notebooks: ReadonlyArray<{ id: string; name: string }>,
  now: Date,
): NotebookTime[] {
  const since = addDays(now, -RECENT_DAYS).getTime();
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
