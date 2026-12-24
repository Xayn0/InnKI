import { describe, expect, it } from 'vitest';
import { createEmptyScene } from '@/features/canvas/model/types';
import { textElement } from '../testFixtures';
import {
  DAY_MS,
  daysLeft,
  isAutoVersionDue,
  isExpired,
  MAX_VERSIONS_PER_DOCUMENT,
  MIN_AUTO_INTERVAL_MS,
  sceneHash,
  selectOverflow,
  selectVersionsToKeep,
} from './versionRetention';

const NOW = Date.parse('2026-12-24T14:00:00.000Z');
const iso = (ms: number) => new Date(ms).toISOString();

describe('sceneHash', () => {
  it('matches equal scenes even when keys are inserted in different order', () => {
    const a = {
      ...createEmptyScene('dots'),
      elements: { t1: textElement('t1', 'hello') },
      order: ['t1'],
    };
    const b = {
      order: ['t1'],
      paper: 'dots' as const,
      version: 1 as const,
      elements: { t1: { ...textElement('t1', 'hello'), groupId: undefined } },
    };
    expect(sceneHash(a)).toBe(sceneHash(b));
  });

  it('changes when content or paper style changes', () => {
    const empty = createEmptyScene('dots');
    const grid = createEmptyScene('grid');
    const withText = { ...empty, elements: { a: textElement('a', 'x') }, order: ['a'] };
    expect(sceneHash(empty)).not.toBe(sceneHash(grid));
    expect(sceneHash(empty)).not.toBe(sceneHash(withText));
  });
});

describe('isAutoVersionDue', () => {
  it('waits 10 minutes after the last stored version', () => {
    expect(isAutoVersionDue(null, NOW)).toBe(true);
    expect(isAutoVersionDue(iso(NOW - MIN_AUTO_INTERVAL_MS + 1), NOW)).toBe(false);
    expect(isAutoVersionDue(iso(NOW - MIN_AUTO_INTERVAL_MS), NOW)).toBe(true);
  });
});

describe('selectVersionsToKeep', () => {
  it('keeps every version from the last 24 hours', () => {
    const versions = Array.from({ length: 12 }, (_, index) => ({
      id: `v-${index}`,
      savedAt: iso(NOW - index * 60 * 60 * 1000),
    }));
    const { keep, remove } = selectVersionsToKeep(versions, NOW);
    expect(keep).toHaveLength(12);
    expect(remove).toHaveLength(0);
  });

  it('keeps only the latest version of each day beyond 24 hours, and drops anything over 30 days', () => {
    const versions = [
      // Within 24h (Dec 24 14:00 -> Dec 23 14:00): both Dec 23 afternoon snapshots stay.
      { id: 'dec24-13', savedAt: '2026-12-24T13:00:00.000Z' },
      { id: 'dec23-18', savedAt: '2026-12-23T18:00:00.000Z' },
      { id: 'dec23-15', savedAt: '2026-12-23T15:00:00.000Z' },
      // Earlier on Dec 23 (> 24h old): dropped because Dec 23 already has newer snapshots.
      { id: 'dec23-09', savedAt: '2026-12-23T09:00:00.000Z' },
      // Dec 22: only the latest of that day stays.
      { id: 'dec22-08', savedAt: '2026-12-22T08:00:00.000Z' },
      { id: 'dec22-21', savedAt: '2026-12-22T21:00:00.000Z' },
      // Dec 20: only one on that day, stays.
      { id: 'dec20-12', savedAt: '2026-12-20T12:00:00.000Z' },
      // 29 days old: stays.
      { id: 'day-29', savedAt: iso(NOW - 29 * DAY_MS) },
      // 30 days + 1 minute old: expired.
      { id: 'expired', savedAt: iso(NOW - 30 * DAY_MS - 60_000) },
    ];

    const { keep, remove } = selectVersionsToKeep(versions, NOW);
    expect(keep.map(({ id }) => id)).toEqual([
      'dec24-13',
      'dec23-18',
      'dec23-15',
      'dec22-21',
      'dec20-12',
      'day-29',
    ]);
    expect(remove.map(({ id }) => id).sort()).toEqual(['dec22-08', 'dec23-09', 'expired']);
  });

  it('caps kept versions at 60 per document, dropping the oldest ones', () => {
    const versions = Array.from({ length: 75 }, (_, index) => ({
      id: `v-${String(index).padStart(2, '0')}`,
      savedAt: iso(NOW - index * 10 * 60 * 1000),
    }));
    const { keep, remove } = selectVersionsToKeep(versions, NOW);
    expect(keep).toHaveLength(MAX_VERSIONS_PER_DOCUMENT);
    expect(remove).toHaveLength(15);
    expect(keep[0]?.id).toBe('v-00');
    expect(keep.at(-1)?.id).toBe('v-59');
  });
});

describe('selectOverflow and expiration helpers', () => {
  it('drops the oldest entries above the cap while protecting newly inserted ids', () => {
    const items = [
      { id: 'old', at: '2026-12-01T00:00:00.000Z' },
      { id: 'mid', at: '2026-12-10T00:00:00.000Z' },
      { id: 'new', at: '2026-12-20T00:00:00.000Z' },
    ];
    expect(selectOverflow(items, (i) => i.at, 2).map(({ id }) => id)).toEqual(['old']);
    expect(selectOverflow(items, (i) => i.at, 2, new Set(['old'])).map(({ id }) => id)).toEqual([
      'mid',
    ]);
  });

  it('computes expiration and remaining days accurately', () => {
    expect(isExpired(iso(NOW - 30 * DAY_MS), NOW)).toBe(false);
    expect(isExpired(iso(NOW - 30 * DAY_MS - 1), NOW)).toBe(true);
    expect(daysLeft(iso(NOW - 1000), NOW)).toBe(30);
    expect(daysLeft(iso(NOW - 29 * DAY_MS - 12 * 60 * 60 * 1000), NOW)).toBe(1);
    expect(daysLeft(iso(NOW - 31 * DAY_MS), NOW)).toBe(0);
  });
});
