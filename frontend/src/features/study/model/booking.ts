/** The form for booking a session: what it begins with, and whether it can be booked like that. */
import type { StudyPlanId, StudySession } from '@/services/persistence';
import { addDays, dayKey, formatTime, fromInputs, startOfDay, toInputTime } from './days';
import { findOverlap } from './sessions';

/** Stands for a notebook that is created along with the booking. */
export const NEW_NOTEBOOK = 'new';

export const LENGTHS = [25, 30, 45, 60, 90, 120, 150, 180, 240, 300] as const;

export interface BookingForm {
  title: string;
  /** An id, or NEW_NOTEBOOK. */
  notebookId: string;
  day: string;
  time: string;
  minutes: number;
  plan: StudyPlanId;
  goals: string[];
}

interface Basis {
  day?: Date;
  notebookId?: string;
  session?: StudySession;
  /** The session is over, and the user wants another one like it. */
  isCopy?: boolean;
}

export function createForm({ day, notebookId, session, isCopy }: Basis, now: Date): BookingForm {
  const start = session && !isCopy ? new Date(session.startsAt) : suggestStart(day ?? now, now);
  return {
    title: session?.title ?? '',
    notebookId: session?.notebookId ?? notebookId ?? NEW_NOTEBOOK,
    day: dayKey(start),
    time: toInputTime(start),
    minutes: session?.plannedMinutes ?? 60,
    plan: session?.plan ?? 'pomodoro',
    goals: session && session.goals.length > 0 ? session.goals.map(({ text }) => text) : [''],
  };
}

/** The next half hour that leaves a few minutes to get ready, or ten in the morning on later days. */
function suggestStart(day: Date, now: Date): Date {
  if (dayKey(day) > dayKey(now)) {
    const morning = startOfDay(day);
    morning.setHours(10);
    return morning;
  }
  const start = new Date(now.getTime() + 5 * 60 * 1000);
  start.setMinutes(Math.ceil((start.getMinutes() + 1) / 30) * 30, 0, 0);
  return start;
}

export type FormCheck =
  { isValid: true; startsAt: Date } | { isValid: false; field: 'title' | 'time'; message: string };

/** A session that has just begun can still be booked. */
const LATE_MS = 10 * 60 * 1000;
const MAX_DAYS_AHEAD = 366;

export function checkForm(
  form: BookingForm,
  sessions: readonly StudySession[],
  now: Date,
  editedId?: string,
): FormCheck {
  if (form.notebookId === NEW_NOTEBOOK && form.title.trim() === '') {
    return { isValid: false, field: 'title', message: 'Say what you want to study.' };
  }
  const startsAt = fromInputs(form.day, form.time);
  const refuse = (message: string): FormCheck => ({ isValid: false, field: 'time', message });
  if (!startsAt) return refuse('Choose a day and a time.');
  if (startsAt.getTime() < now.getTime() - LATE_MS) {
    return refuse('That is in the past. Choose a later time.');
  }
  if (startsAt > addDays(now, MAX_DAYS_AHEAD)) {
    return refuse('That is more than a year away. Choose an earlier day.');
  }
  const booking = { id: editedId, startsAt, minutes: form.minutes };
  const overlap = findOverlap(sessions, booking, now.getTime());
  if (overlap) {
    return refuse(`You already booked “${overlap.title}” at ${formatTime(overlap.startsAt)}.`);
  }
  return { isValid: true, startsAt };
}
