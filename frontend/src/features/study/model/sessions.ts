import type { StudySession } from '@/services/persistence';
import { dayKey } from './days';

export type BookedSession = StudySession & { plannedMinutes: number };

export type SessionStatus = 'upcoming' | 'running' | 'done' | 'partly' | 'missed';

const DONE_SHARE = 0.5;

const MIN_STUDIED_SECONDS = 60;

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

  if (now < endOf(session) && reviewedAt === null) {
    return now < startOf(session) ? 'upcoming' : 'running';
  }
  return studiedSeconds >= MIN_STUDIED_SECONDS ? 'partly' : 'missed';
}

export function isOpen(session: BookedSession, now: number): boolean {
  return session.reviewedAt === null && now < endOf(session);
}

export function currentSession(
  sessions: readonly StudySession[],
  now: number,
): BookedSession | null {
  return (
    sessions.filter(isBooked).find((session) => isOpen(session, now) && startOf(session) <= now) ??
    null
  );
}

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

export type DayStatus = 'none' | 'ahead' | 'done' | 'partly' | 'missed';

export interface DaySummary {
  key: string;
  status: DayStatus;

  booked: BookedSession[];

  studiedSeconds: number;
}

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

function statusOfDay(booked: BookedSession[], now: number): DayStatus {
  if (booked.length === 0) return 'none';
  const over = booked
    .map((session) => statusOf(session, now))
    .filter((status) => status !== 'upcoming' && status !== 'running');
  if (over.length === 0) return 'ahead';
  if (over.filter((status) => status === 'done').length >= over.length / 2) return 'done';
  return over.every((status) => status === 'missed') ? 'missed' : 'partly';
}
