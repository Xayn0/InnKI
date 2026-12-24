/** Plain-words timestamps and retention labels for version history and Recently deleted. */
import { daysLeft, type VersionReason } from '@/services/persistence';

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

/** Formats a past timestamp in plain words, e.g. "Just now", "5 minutes ago", "Yesterday at 14:20". */
export function formatPlainTime(isoTimestamp: string, nowMs: number = Date.now()): string {
  const date = new Date(isoTimestamp);
  const timeMs = date.getTime();
  if (Number.isNaN(timeMs)) return isoTimestamp;

  const diff = nowMs - timeMs;
  if (diff < MINUTE_MS) return 'Just now';
  if (diff < HOUR_MS) {
    const minutes = Math.floor(diff / MINUTE_MS);
    return minutes === 1 ? '1 minute ago' : `${minutes} minutes ago`;
  }

  const now = new Date(nowMs);
  if (isSameLocalDay(date, now)) return `Today at ${timeFormat.format(date)}`;
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (isSameLocalDay(date, yesterday)) return `Yesterday at ${timeFormat.format(date)}`;
  return dateTimeFormat.format(date);
}

/** Full readable date and time for tooltips and preview headers. */
export function formatFullTime(isoTimestamp: string): string {
  const date = new Date(isoTimestamp);
  return Number.isNaN(date.getTime()) ? isoTimestamp : fullFormat.format(date);
}

/** Short label explaining why a version was kept. */
export function reasonLabel(reason: VersionReason): string {
  switch (reason) {
    case 'open':
      return 'Before editing';
    case 'before-restore':
      return 'Before restore';
    case 'auto':
      return 'Saved snapshot';
  }
}

/** Plain words for how many days remain before automatic deletion. */
export function formatDaysLeft(deletedAt: string, nowMs: number = Date.now()): string {
  const remaining = daysLeft(deletedAt, nowMs);
  if (remaining <= 1) return '1 day left';
  return `${remaining} days left`;
}

function isSameLocalDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}
