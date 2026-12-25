/** What a study session is right now, and what a day looks like in the tracker. */
import type { StudySession } from '@/services/persistence';
import { dayKey } from './days';

export type BookedSession = StudySession & { plannedMinutes: number };

/**
 * `done` when the user was here for a considerable part of it, `partly` for less, and `missed` for not
 * at all.
 */
export type SessionStatus = 'upcoming' | 'running' | 'done' | 'partly' | 'missed';

/** What counts as considerable. Breaks belong to a session, so this cannot be close to all of it. */
const DONE_SHARE = 0.5;
/** Opening the app for a moment is not studying. */
const MIN_STUDIED_SECONDS = 60;
/** A booked session can be started this early. */
const EARLY_START_MS = 15 * 60 * 1000;

export function isBooked(session: StudySession): session is BookedSession {
  return session.plannedMinutes !== null;
}

export function startOf({ startsAt }: StudySession): number {
  return new Date(startsAt).getTime();
}

export function endOf(session: BookedSession): number {
  return startOf(session) + session.plannedMinutes * 60 * 1000;
}

export function isMostlyStudied({ studiedSeconds, plannedMinutes }: BookedSession): boolean {
  return studiedSeconds >= plannedMinutes * 60 * DONE_SHARE;
}

export function statusOf(session: BookedSession, now: number): SessionStatus {
  const { studiedSeconds, reviewedAt } = session;
  if (isMostlyStudied(session)) return 'done';
  // Whoever has said how it went is finished with it.
  if (now < endOf(session) && reviewedAt === null) {
    return now < startOf(session) ? 'upcoming' : 'running';
  }
  return studiedSeconds >= MIN_STUDIED_SECONDS ? 'partly' : 'missed';
}

/** Whether the session still lies ahead or goes on, also when enough of it is done already. */
export function isOpen(session: BookedSession, now: number): boolean {
  return session.reviewedAt === null && now < endOf(session);
}

/** The booked session that time spent now belongs to. */
export function currentSession(
  sessions: readonly StudySession[],
  now: number,
): BookedSession | null {
  return (
    sessions.filter(isBooked).find((session) => isOpen(session, now) && startOf(session) <= now) ??
    null
  );
}

/** The same, or one that begins so soon that it can be started early. */
export function startableSession(
  sessions: readonly StudySession[],
  now: number,
): BookedSession | null {
  return currentSession(sessions, now) ?? currentSession(sessions, now + EARLY_START_MS);
}

export function nextSession(sessions: readonly StudySession[], now: number): BookedSession | null {
  const ahead = sessions.filter(isBooked).filter((session) => isOpen(session, now));
  return ahead.sort((a, b) => startOf(a) - startOf(b))[0] ?? null;
}

/** The latest session with goals that is over and that the user has not said anything about. */
export function sessionToReview(
  sessions: readonly StudySession[],
  now: number,
): BookedSession | null {
  const waiting = sessions.filter(isBooked).filter((session) => {
    const isOver = now >= endOf(session) && session.reviewedAt === null;
    return isOver && session.goals.length > 0 && session.studiedSeconds >= MIN_STUDIED_SECONDS;
  });
  return waiting.sort((a, b) => startOf(b) - startOf(a))[0] ?? null;
}

/** Two sessions at once would both count the same time. */
export function findOverlap(
  sessions: readonly StudySession[],
  { id, startsAt, minutes }: { id?: string; startsAt: Date; minutes: number },
  now: number,
): BookedSession | null {
  const start = startsAt.getTime();
  const end = start + minutes * 60 * 1000;
  return (
    sessions
      .filter(isBooked)
      .find(
        (session) =>
          session.id !== id &&
          isOpen(session, now) &&
          startOf(session) < end &&
          endOf(session) > start,
      ) ?? null
  );
}

/** `none` when nothing was booked, `ahead` when what is booked has not happened yet. */
export type DayStatus = 'none' | 'ahead' | 'done' | 'partly' | 'missed';

export interface DaySummary {
  key: string;
  status: DayStatus;
  /** In the order of time. */
  booked: BookedSession[];
  /** All time, also what was not booked. */
  studiedSeconds: number;
}

/** What happened on each day that has a session, by its key. */
export function summarizeDays(
  sessions: readonly StudySession[],
  now: number,
): Map<string, DaySummary> {
  const days = new Map<string, StudySession[]>();
  for (const session of sessions) {
    const key = dayKey(session.startsAt);
    days.set(key, [...(days.get(key) ?? []), session]);
  }
  return new Map([...days].map(([key, list]) => [key, summarizeDay(key, list, now)]));
}

function summarizeDay(key: string, sessions: StudySession[], now: number): DaySummary {
  const booked = sessions.filter(isBooked).sort((a, b) => startOf(a) - startOf(b));
  const studiedSeconds = sessions.reduce((sum, session) => sum + session.studiedSeconds, 0);
  return { key, booked, studiedSeconds, status: statusOfDay(booked, now) };
}

/** A day is judged by the sessions that are over: done if at least half of them are. */
function statusOfDay(booked: BookedSession[], now: number): DayStatus {
  if (booked.length === 0) return 'none';
  const over = booked
    .map((session) => statusOf(session, now))
    .filter((status) => status !== 'upcoming' && status !== 'running');
  if (over.length === 0) return 'ahead';
  if (over.filter((status) => status === 'done').length >= over.length / 2) return 'done';
  return over.every((status) => status === 'missed') ? 'missed' : 'partly';
}
