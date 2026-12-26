export const DAY_MS = 24 * 60 * 60 * 1000;
export const RETENTION_MS = 30 * DAY_MS;

export function isExpired(since: string, now: number): boolean {
  return now - Date.parse(since) > RETENTION_MS;
}

export function daysLeft(since: string, now: number): number {
  return Math.max(1, Math.ceil((Date.parse(since) + RETENTION_MS - now) / DAY_MS));
}
