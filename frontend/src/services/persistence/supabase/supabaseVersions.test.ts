import type { SupabaseClient } from '@supabase/supabase-js';
import { expect, it, vi } from 'vitest';
import { contentWith } from '../testFixtures';
import type { AssetStore } from '../types';
import type { Database } from './database.types';
import { createSupabaseVersions } from './supabaseVersions';

it('says whose a version is, so that the database can refuse it once somebody else is signed in', async () => {
  const upsert = vi.fn(async (_row: object) => ({ data: null, error: null, status: 201 }));
  const eq = async () => ({ data: [], error: null, status: 200 });
  const client = { from: () => ({ select: () => ({ eq }), upsert }) };
  const versions = createSupabaseVersions(
    client as unknown as SupabaseClient<Database>,
    'ada',
    {} as AssetStore,
  );
  const { scene } = contentWith([]);
  await versions.saveVersion({ documentId: 'doc', reason: 'open', scene });
  expect(upsert.mock.calls[0]?.[0]).toMatchObject({ owner_id: 'ada', document_id: 'doc', scene });
});
