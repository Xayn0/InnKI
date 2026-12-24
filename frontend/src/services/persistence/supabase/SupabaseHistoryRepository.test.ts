/** What the history must not do to files and to other accounts. The rest is in history.spec.ts. */
import type { SupabaseClient } from '@supabase/supabase-js';
import { expect, it, vi } from 'vitest';
import { DAY_MS } from '../lib/versionRetention';
import { contentWith } from '../testFixtures';
import type { Database } from './database.types';
import type { SupabaseAssetStore } from './SupabaseAssetStore';
import { SupabaseHistoryRepository } from './SupabaseHistoryRepository';
import type { SupabaseWorkspaceRepository } from './SupabaseWorkspaceRepository';

const NOW = Date.parse('2026-12-24T12:00:00.000Z');

/** Answers every query with no rows, for the user who is signed in by now. */
function createHistory(signedIn: string, assets: Partial<SupabaseAssetStore> = {}) {
  const insert = vi.fn();
  const query: Record<string, unknown> = {
    then: (resolve: (response: object) => void) => resolve({ data: [], error: null, status: 200 }),
  };
  for (const step of ['select', 'eq', 'lt', 'order', 'range', 'single']) query[step] = () => query;
  query.insert = insert.mockReturnValue(query);
  const client = {
    from: () => query,
    auth: { getSession: async () => ({ data: { session: { user: { id: signedIn } } } }) },
  };
  const history = new SupabaseHistoryRepository(
    client as unknown as SupabaseClient<Database>,
    'ada',
    {} as SupabaseWorkspaceRepository,
    assets as SupabaseAssetStore,
    () => NOW,
  );
  return { history, insert };
}

it('does not store a version once somebody else is signed in', async () => {
  const { history, insert } = createHistory('bob');
  const version = { documentId: 'doc', reason: 'open' as const, scene: contentWith([]).scene };
  await expect(history.saveVersion(version)).rejects.toThrow();
  expect(insert).not.toHaveBeenCalled();
});

it('leaves a picture alone whose document may still wait in a note on another device', async () => {
  const lastWeek = NOW - 7 * DAY_MS;
  const listOlderThan = async (cutoff: number) => (lastWeek < cutoff ? ['picture'] : []);
  const remove = vi.fn(async () => {});
  await createHistory('ada', { listOlderThan, delete: remove }).history.purgeExpired();
  expect(remove).not.toHaveBeenCalled();
});
