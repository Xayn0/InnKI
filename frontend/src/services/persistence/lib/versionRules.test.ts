import { describe, expect, it, vi } from 'vitest';
import { createEmptyScene } from '@/features/canvas/model/types';
import type { DocumentVersionMeta, VersionReason } from '../types';
import { DAY_MS } from './retention';
import { sceneHash } from './sceneHash';
import { AUTO_INTERVAL_MS, hashIfNew, versionsToKeep } from './versionRules';

const NOW = Date.parse('2026-12-24T14:00:00.000Z');
const HOUR_MS = 60 * 60 * 1000;
const ago = (ms: number) => ({ savedAt: new Date(NOW - ms).toISOString() });

describe('versionsToKeep', () => {
  it('keeps everything of the last 24 hours, newest first', () => {
    const versions = Array.from({ length: 24 }, (_, hours) => ago(hours * HOUR_MS));
    expect(versionsToKeep(versions.toReversed(), NOW)).toEqual(versions);
  });

  it('keeps the last one of each day before that, for 30 days', () => {
    const kept = [
      { savedAt: '2026-12-24T13:00:00.000Z' },
      { savedAt: '2026-12-23T18:00:00.000Z' },
      { savedAt: '2026-12-23T15:00:00.000Z' },
      { savedAt: '2026-12-22T21:00:00.000Z' },
      { savedAt: '2026-12-20T12:00:00.000Z' },
      ago(30 * DAY_MS),
    ];
    const removed = [
      // Older than 24 hours, and there is a later one of the same day.
      { savedAt: '2026-12-23T09:00:00.000Z' },
      { savedAt: '2026-12-22T08:00:00.000Z' },
      ago(30 * DAY_MS + 1),
    ];
    expect(versionsToKeep([...removed, ...kept], NOW)).toEqual(kept);
  });

  it('keeps the newest 60 of a document that changes all day', () => {
    const versions = Array.from({ length: 75 }, (_, index) => ago(index * AUTO_INTERVAL_MS));
    expect(versionsToKeep(versions, NOW)).toEqual(versions.slice(0, 60));
  });
});

describe('hashIfNew', () => {
  const scene = createEmptyScene('grid');
  const pause = vi.fn(async () => {});
  const hashOf = (reason: VersionReason, existing: DocumentVersionMeta[]) =>
    hashIfNew({ documentId: 'doc', reason, scene }, existing, NOW, pause);
  const version = (ms: number, hash = 'other'): DocumentVersionMeta => ({
    ...ago(ms),
    id: 'id',
    documentId: 'doc',
    reason: 'auto',
    sceneHash: hash,
  });

  it('leaves 10 minutes between automatic versions, but always keeps the one before a restore', async () => {
    const hash = await sceneHash(scene);
    expect(await hashOf('auto', [])).toBe(hash);
    expect(await hashOf('auto', [version(AUTO_INTERVAL_MS)])).toBe(hash);
    expect(await hashOf('auto', [version(AUTO_INTERVAL_MS - 1)])).toBeNull();
    expect(await hashOf('before-restore', [version(0)])).toBe(hash);
  });

  it('keeps no state twice', async () => {
    expect(await hashOf('open', [version(DAY_MS, await sceneHash(scene))])).toBeNull();
  });

  it('pauses before the scene is stored', async () => {
    pause.mockClear();
    await hashOf('open', []);
    expect(pause).toHaveBeenCalled();
  });
});
