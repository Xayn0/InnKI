import type { DocumentVersionMeta, NewVersion } from '../types';
import { DAY_MS, isExpired } from './retention';
import { sceneHash } from './sceneHash';

export const AUTO_INTERVAL_MS = 10 * 60 * 1000;
const MAX_VERSIONS_PER_DOCUMENT = 60;

export function versionsToKeep<T extends { savedAt: string }>(
  versions: readonly T[],
  now: number,
): T[] {
  const isRecent = ({ savedAt }: T) => now - Date.parse(savedAt) <= DAY_MS;
  return newestFirst(versions)
    .filter(({ savedAt }) => !isExpired(savedAt, now))
    .filter((version, index, all) => isRecent(version) || dayOf(version) !== dayOf(all[index - 1]))
    .slice(0, MAX_VERSIONS_PER_DOCUMENT);
}

export function newestFirst<T extends { savedAt: string }>(versions: readonly T[]): T[] {
  return versions.toSorted((a, b) => b.savedAt.localeCompare(a.savedAt));
}

export async function hashIfNew(
  { reason, scene }: NewVersion,
  existing: readonly DocumentVersionMeta[],
  now: number,
  pause: () => Promise<void>,
): Promise<string | null> {
  const isTooSoon = existing.some(({ savedAt }) => now - Date.parse(savedAt) < AUTO_INTERVAL_MS);
  if (reason === 'auto' && isTooSoon) return null;
  const hash = await sceneHash(scene, pause);
  if (existing.some((version) => version.sceneHash === hash)) return null;

  await pause();
  return hash;
}

function dayOf(version: { savedAt: string } | undefined): string | undefined {
  return version?.savedAt.slice(0, 'YYYY-MM-DD'.length);
}
