import type { StudySession } from '@/services/persistence';
import { addDays, startOfWeek } from './days';
import { isBooked, isOpen, startOf, statusOf, type BookedSession } from './sessions';

export const DEFAULT_START_HOUR = 8;
export const DEFAULT_END_HOUR = 22;
export const REFERENCE_DURATION_MINUTES = 180;

export interface TimelineBounds {
  startHour: number;
  endHour: number;
  hours: number[];
}

export function timelineBounds(sessions: readonly BookedSession[]): TimelineBounds {
  let minHour = DEFAULT_START_HOUR;
  let maxHour = DEFAULT_END_HOUR;
  for (const session of sessions) {
    const start = new Date(session.startsAt);
    const startMin = start.getHours() * 60 + start.getMinutes();
    const endMin = startMin + session.plannedMinutes;
    minHour = Math.min(minHour, Math.floor(startMin / 60));
    maxHour = Math.max(maxHour, Math.min(24, Math.ceil(endMin / 60)));
  }
  const startHour = Math.max(0, minHour);
  const endHour = Math.min(24, Math.max(startHour + 1, maxHour));
  const hours: number[] = [];
  for (let hour = startHour; hour <= endHour; hour += 2) hours.push(hour);
  return { startHour, endHour, hours };
}

export interface SessionPlacement {
  leftPct: number;
  widthPct: number;
  labelSide: 'inside' | 'right' | 'left';
}

export function sessionPlacement(session: BookedSession, bounds: TimelineBounds): SessionPlacement {
  const minBound = bounds.startHour * 60;
  const maxBound = bounds.endHour * 60;
  const span = Math.max(60, maxBound - minBound);
  const start = new Date(session.startsAt);
  const startMin = start.getHours() * 60 + start.getMinutes();
  const endMin = startMin + session.plannedMinutes;
  const clampedStart = Math.max(minBound, Math.min(maxBound, startMin));
  const clampedEnd = Math.max(clampedStart, Math.min(maxBound, endMin));
  const leftPct = ((clampedStart - minBound) / span) * 100;
  const widthPct = ((clampedEnd - clampedStart) / span) * 100;
  const labelSide: SessionPlacement['labelSide'] =
    widthPct >= 22 ? 'inside' : leftPct + widthPct > 72 ? 'left' : 'right';
  return { leftPct, widthPct, labelSide };
}

export function durationBarPercent(
  minutes: number,
  referenceMinutes = REFERENCE_DURATION_MINUTES,
): number {
  return Math.round(Math.max(14, Math.min(100, (minutes / referenceMinutes) * 100)));
}

export function monthGrid(anchor: Date): Date[] {
  const firstOfMonth = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  const lastOfMonth = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0);
  const gridStart = startOfWeek(firstOfMonth);
  const gridEnd = addDays(startOfWeek(lastOfMonth), 6);
  const days: Date[] = [];
  for (let day = gridStart; day.getTime() <= gridEnd.getTime(); day = addDays(day, 1)) {
    days.push(day);
  }
  return days;
}

export function upcomingBooked(sessions: readonly StudySession[], now: number): BookedSession[] {
  return sessions
    .filter(isBooked)
    .filter((session) => isOpen(session, now))
    .sort((a, b) => startOf(a) - startOf(b));
}

export function pastBooked(sessions: readonly StudySession[], now: number): BookedSession[] {
  return sessions
    .filter(isBooked)
    .filter((session) => !isOpen(session, now))
    .sort((a, b) => startOf(b) - startOf(a));
}

export function canModifySession(session: BookedSession, now: number): boolean {
  const status = statusOf(session, now);
  return status === 'upcoming' || (status === 'running' && session.studiedSeconds < 60);
}

const monthTitleFormat = new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric' });

export function formatMonthTitle(date: Date): string {
  return monthTitleFormat.format(date);
}
