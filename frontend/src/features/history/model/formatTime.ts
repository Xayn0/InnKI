/** Times in plain words, for version history and Recently deleted. */
import { daysLeft } from '@/services/persistence';

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;

const timeFormat = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });
const dateTimeFormat = new Intl.DateTimeFormat(undefined, {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});
const fullFormat = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
  timeStyle: 'short',
});

/** "Just now", "5 minutes ago", "Yesterday at 14:20" or "10 Dec, 11:00". */
export function formatPlainTime(timestamp: string, now: number = Date.now()): string {
  const date = new Date(timestamp);
  const age = now - date.getTime();
  if (age < MINUTE_MS) return 'Just now';
  if (age < HOUR_MS) {
    const minutes = Math.floor(age / MINUTE_MS);
    return minutes === 1 ? '1 minute ago' : `${minutes} minutes ago`;
  }

  const today = new Date(now);
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  const day = date.toDateString();
  if (day === today.toDateString()) return `Today at ${timeFormat.format(date)}`;
  if (day === yesterday.toDateString()) return `Yesterday at ${timeFormat.format(date)}`;
  return dateTimeFormat.format(date);
}

/** The same after other words: "just now", "yesterday at 14:20". */
export function formatTimeInSentence(timestamp: string, now?: number): string {
  const time = formatPlainTime(timestamp, now);
  return time.replace(/^(Just|Today|Yesterday)/, (word) => word.toLowerCase());
}

export function formatFullTime(timestamp: string): string {
  return fullFormat.format(new Date(timestamp));
}

/** How long something stays in Recently deleted. */
export function formatDaysLeft(deletedAt: string, now: number = Date.now()): string {
  const days = daysLeft(deletedAt, now);
  return days === 1 ? '1 day left' : `${days} days left`;
}
