/** What the app decides. What the database does is in supabase/tests/history_rules.test.sql. */
import type { SupabaseClient } from '@supabase/supabase-js';
import { expect, it, vi } from 'vitest';
import { DAY_MS } from '../lib/retention';
import type { Database } from './database.types';
import type { SupabaseAssetStore } from './SupabaseAssetStore';
import { createSupabaseTrash } from './supabaseTrash';

const DOCUMENT = { asset_id: 'used-pdf', scene_asset_ids: ['used-picture'] };

it('deletes files that nothing uses, but not before a device can have saved its note about them', async () => {
  const ages = { 'used-pdf': 40, 'used-picture': 40, unused: 31, 'in-a-note': 7 };
  const isOlder = (days: number, time: number) => Date.now() - days * DAY_MS < time;
  const remove = vi.fn(async () => {});
  const assets = {
    listOlderThan: async (time: number) =>
      Object.entries(ages).flatMap(([id, days]) => (isOlder(days, time) ? [id] : [])),
    delete: remove,
  };
  await createSupabaseTrash(
    clientWith({ documents: [DOCUMENT] }),
    assets as unknown as SupabaseAssetStore,
  ).purgeExpired();
  expect(remove.mock.calls).toEqual([['unused']]);
});

/** Answers every query with the rows of its table. */
function clientWith(tables: Record<string, object[]>): SupabaseClient<Database> {
  const from = (table: string) => {
    const response = { data: tables[table] ?? [], error: null, status: 200 };
    const query = {
      select: () => query,
      order: () => query,
      range: async () => response,
    };
    return query;
  };
  return { from } as unknown as SupabaseClient<Database>;
}
