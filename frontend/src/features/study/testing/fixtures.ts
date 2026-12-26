import type { StudySession } from '@/services/persistence';
import type { BookedSession } from '../model/sessions';

export const NOON = new Date(2026, 11, 23, 12);
export const MINUTE = 60 * 1000;
export const HOUR = 60 * MINUTE;

let count = 0;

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

export function timed(start: Date | number, studied: number, notebookId = 'math'): StudySession {
  return { ...booked(start, studied, { notebookId }), plannedMinutes: null };
}

export function daysAgo(days: number, hour: number): Date {
  return new Date(NOON.getFullYear(), NOON.getMonth(), NOON.getDate() - days, hour);
}
