/** Calendar days in the time zone of the device, and how times are written. */

/** "2026-12-25" for the day a moment falls on here. */
export function dayKey(time: Date | string | number): string {
  const date = new Date(time);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function startOfDay(time: Date): Date {
  return new Date(time.getFullYear(), time.getMonth(), time.getDate());
}

/** By the calendar, so that days with 23 or 25 hours do not matter. */
export function addDays(time: Date, days: number): Date {
  const date = new Date(time);
  date.setDate(date.getDate() + days);
  return date;
}

/** The Monday of the week, at midnight. */
export function startOfWeek(time: Date): Date {
  return addDays(startOfDay(time), -((time.getDay() + 6) % 7));
}

export function weekDays(monday: Date): Date[] {
  return Array.from({ length: 7 }, (_, index) => addDays(monday, index));
}

const time = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const weekday = new Intl.DateTimeFormat('en', { weekday: 'short' });
const longWeekday = new Intl.DateTimeFormat('en', { weekday: 'long' });
const shortDate = new Intl.DateTimeFormat('en', { day: 'numeric', month: 'short' });

export const formatTime = (date: Date | string) => time.format(new Date(date));
export const formatWeekday = (date: Date) => weekday.format(date);
export const formatDate = (date: Date) => shortDate.format(date);

/** "Today", "Tomorrow", "Yesterday", or "Friday, Dec 25". */
export function formatDay(date: Date, now: Date): string {
  const names: Array<[days: number, name: string]> = [
    [0, 'Today'],
    [1, 'Tomorrow'],
    [-1, 'Yesterday'],
  ];
  const known = names.find(([days]) => dayKey(addDays(now, days)) === dayKey(date));
  return known?.[1] ?? `${longWeekday.format(date)}, ${shortDate.format(date)}`;
}

/** "45 min", "2 h", "1 h 30 min". */
export function formatMinutes(minutes: number): string {
  const rounded = Math.round(minutes);
  const hours = Math.floor(rounded / 60);
  const rest = rounded % 60;
  if (hours === 0) return `${rest} min`;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

/** "24:59", or "1:29:59" from an hour on. */
export function formatClock(seconds: number): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = pad(seconds % 60);
  return hours > 0 ? `${hours}:${pad(minutes)}:${rest}` : `${minutes}:${rest}`;
}

/** For `<input type="date">` and `<input type="time">`, which work in local time. */
export function toInputTime(date: Date): string {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

/** Null while one of the fields is empty. */
export function fromInputs(day: string, clock: string): Date | null {
  const date = new Date(`${day}T${clock}`);
  return Number.isNaN(date.getTime()) ? null : date;
}
