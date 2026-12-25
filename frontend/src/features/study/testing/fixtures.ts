/** Study sessions for tests. */
import type { StudySession } from '@/services/persistence';
import type { BookedSession } from '../model/sessions';

/** A Wednesday at noon, in the time zone of the device. */
export const NOON = new Date(2026, 11, 23, 12);
export const MINUTE = 60 * 1000;
export const HOUR = 60 * MINUTE;

let count = 0;

/** An hour that was booked for `start`, and of which `studied` minutes happened. */
export function booked(
  start: Date | number,
  studied = 0,
  details: Partial<StudySession> = {},
): BookedSession {
  count += 1;
  return {
    id: `session-${count}`,
    notebookId: 'math',
    title: 'Linear algebra',
    plan: 'pomodoro',
    startsAt: new Date(start).toISOString(),
    goals: [],
    studiedSeconds: studied * 60,
    reviewedAt: null,
    ...details,
    plannedMinutes: details.plannedMinutes ?? 60,
  };
}

/** Time from a timer that nobody had booked. */
export function timed(start: Date | number, studied: number, notebookId = 'math'): StudySession {
  return { ...booked(start, studied, { notebookId }), plannedMinutes: null };
}

/** The same time on another day: `daysAgo(2, 9)` is nine o'clock the day before yesterday. */
export function daysAgo(days: number, hour: number): Date {
  return new Date(NOON.getFullYear(), NOON.getMonth(), NOON.getDate() - days, hour);
}
