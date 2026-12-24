/**
 * Pure retention and thinning rules for version history and Recently deleted.
 *
 *   - Periodic snapshots are saved at most once every 10 minutes while the canvas changes.
 *   - Every version from the last 24 hours is kept, then the last version of each UTC day for
 *     30 days, capped at 60 versions per document.
 *   - Account-wide caps (500 versions, 200 deleted documents, 200 deleted folders) match the
 *     Postgres triggers in supabase/migrations/20261224000000_add_version_history_and_trash.sql.
 */
import type { SceneData } from '@/features/canvas/model/types';
import { fingerprint } from './fingerprint';

export const RETENTION_DAYS = 30;
export const DAY_MS = 24 * 60 * 60 * 1000;
export const RETENTION_MS = RETENTION_DAYS * DAY_MS;
export const FULL_HISTORY_WINDOW_MS = DAY_MS;
export const MIN_AUTO_INTERVAL_MS = 10 * 60 * 1000;
export const MAX_VERSIONS_PER_DOCUMENT = 60;
export const MAX_VERSIONS_PER_ACCOUNT = 500;
export const MAX_DELETED_DOCUMENTS = 200;
export const MAX_DELETED_FOLDERS = 200;

/** Canonical hash of a scene so identical canvas states are never stored twice. */
export function sceneHash(scene: SceneData): string {
  return fingerprint(scene) ?? '0';
}

/** Whether enough time has passed since the last stored version for another periodic snapshot. */
export function isAutoVersionDue(lastSavedAt: string | null, nowMs: number): boolean {
  if (lastSavedAt === null) return true;
  const parsed = Date.parse(lastSavedAt);
  return Number.isNaN(parsed) || nowMs - parsed >= MIN_AUTO_INTERVAL_MS;
}

/** Whether a version or deleted item has passed the 30-day retention window. */
export function isExpired(isoTimestamp: string, nowMs: number): boolean {
  const parsed = Date.parse(isoTimestamp);
  return Number.isNaN(parsed) || nowMs - parsed > RETENTION_MS;
}

/** Whole days left before an item expires, at least 1 while still inside the 30-day window. */
export function daysLeft(deletedAt: string, nowMs: number): number {
  const parsed = Date.parse(deletedAt);
  if (Number.isNaN(parsed)) return 0;
  const remaining = parsed + RETENTION_MS - nowMs;
  if (remaining <= 0) return 0;
  return Math.min(RETENTION_DAYS, Math.ceil(remaining / DAY_MS));
}

/**
 * Splits one document's versions into those to keep and those to remove:
 *   1. Anything older than 30 days is removed.
 *   2. Everything within the last 24 hours is kept.
 *   3. Beyond 24 hours, only the latest version of each UTC calendar day is kept.
 *   4. At most 60 versions are kept per document (newest first).
 */
export function selectVersionsToKeep<T extends { id: string; savedAt: string }>(
  versions: readonly T[],
  nowMs: number,
): { keep: T[]; remove: T[] } {
  const remove: T[] = [];
  const valid: T[] = [];

  for (const version of versions) {
    if (isExpired(version.savedAt, nowMs)) remove.push(version);
    else valid.push(version);
  }

  const sorted = [...valid].sort(newestFirst);
  const kept: T[] = [];
  const seenDays = new Set<string>();

  for (const version of sorted) {
    const savedMs = Date.parse(version.savedAt);
    const day = new Date(savedMs).toISOString().slice(0, 10);
    const isWithinFullWindow = nowMs - savedMs <= FULL_HISTORY_WINDOW_MS;
    if (isWithinFullWindow || !seenDays.has(day)) {
      kept.push(version);
      seenDays.add(day);
    } else {
      remove.push(version);
    }
  }

  if (kept.length > MAX_VERSIONS_PER_DOCUMENT) {
    remove.push(...kept.slice(MAX_VERSIONS_PER_DOCUMENT));
    return { keep: kept.slice(0, MAX_VERSIONS_PER_DOCUMENT), remove };
  }
  return { keep: kept, remove };
}

/** Returns the oldest items past `limit` so storage can thin out before hitting a cap. */
export function selectOverflow<T extends { id: string }>(
  items: readonly T[],
  timestampOf: (item: T) => string,
  limit: number,
  protectedIds: ReadonlySet<string> = new Set(),
): T[] {
  if (items.length <= limit) return [];
  const sorted = [...items].sort((a, b) => {
    const aProtected = protectedIds.has(a.id) ? 1 : 0;
    const bProtected = protectedIds.has(b.id) ? 1 : 0;
    if (aProtected !== bProtected) return bProtected - aProtected;
    return compareNewest(timestampOf(a), a.id, timestampOf(b), b.id);
  });
  return sorted.slice(limit);
}

function newestFirst(
  a: { id: string; savedAt: string },
  b: { id: string; savedAt: string },
): number {
  return compareNewest(a.savedAt, a.id, b.savedAt, b.id);
}

function compareNewest(timeA: string, idA: string, timeB: string, idB: string): number {
  const diff = Date.parse(timeB) - Date.parse(timeA);
  if (diff !== 0 && !Number.isNaN(diff)) return diff;
  return idB.localeCompare(idA);
}
