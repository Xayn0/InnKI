export function dayKey(time: Date | string | number): string {
  const date = new Date(time);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function startOfDay(time: Date): Date {
  return new Date(time.getFullYear(), time.getMonth(), time.getDate());
}

export function addDays(time: Date, days: number): Date {
  const date = new Date(time);
  date.setDate(date.getDate() + days);
  return date;
}

export function startOfWeek(time: Date): Date {
  return addDays(startOfDay(time), -((time.getDay() + 6) % 7));
}

export function weekDays(monday: Date): Date[] {
  return Array.from({ length: 7 }, (_, index) => addDays(monday, index));
}

const time = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const weekday = new Intl.DateTimeFormat('en', { weekday: 'short' });
const longWeekday = new Intl.DateTimeFormat('en', { weekday: 'long' });
const shortMonth = new Intl.DateTimeFormat('en', { month: 'short' });
const shortDate = new Intl.DateTimeFormat('en', { day: 'numeric', month: 'short' });

export const formatTime = (date: Date | string) => time.format(new Date(date));
export const formatWeekday = (date: Date) => weekday.format(date);
export const formatDate = (date: Date) => shortDate.format(date);
export const formatMonthDay = (date: Date) => `${shortMonth.format(date)} ${date.getDate()}`;
export const formatDayNum = (date: Date) => String(date.getDate());

export function ordinalNumber(day: number): string {
  const mod100 = day % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${day}th`;
  const mod10 = day % 10;
  if (mod10 === 1) return `${day}st`;
  if (mod10 === 2) return `${day}nd`;
  if (mod10 === 3) return `${day}rd`;
  return `${day}th`;
}

export function formatOrdinalMonthDay(date: Date): string {
  return `${shortMonth.format(date)} ${ordinalNumber(date.getDate())}`;
}

export function formatOrdinalDay(date: Date): string {
  return `${longWeekday.format(date)}, ${formatOrdinalMonthDay(date)}`;
}

export function daysBetween(from: Date, to: Date): number {
  const utcFrom = Date.UTC(from.getFullYear(), from.getMonth(), from.getDate());
  const utcTo = Date.UTC(to.getFullYear(), to.getMonth(), to.getDate());
  return Math.round((utcTo - utcFrom) / 86_400_000);
}

export function formatDay(date: Date, now: Date): string {
  const names: Array<[days: number, name: string]> = [
    [0, 'Today'],
    [1, 'Tomorrow'],
    [-1, 'Yesterday'],
  ];
  const known = names.find(([days]) => dayKey(addDays(now, days)) === dayKey(date));
  return known?.[1] ?? `${longWeekday.format(date)}, ${shortDate.format(date)}`;
}

export function formatMinutes(minutes: number): string {
  const rounded = Math.round(minutes);
  const hours = Math.floor(rounded / 60);
  const rest = rounded % 60;
  if (hours === 0) return `${rest} min`;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

export function formatClock(seconds: number): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = pad(seconds % 60);
  return hours > 0 ? `${hours}:${pad(minutes)}:${rest}` : `${minutes}:${rest}`;
}

export function toInputTime(date: Date): string {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

export function fromInputs(day: string, clock: string): Date | null {
  const date = new Date(`${day}T${clock}`);
  return Number.isNaN(date.getTime()) ? null : date;
}
