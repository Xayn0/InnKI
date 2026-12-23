/** The app's only Supabase client, or null when Supabase is not configured. */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { env } from '@/config/env';
import type { Database } from '@/services/persistence';

export type Supabase = SupabaseClient<Database>;

/** Long enough for a large drawing on a slow connection, but a dead one still ends in an error. */
const DATABASE_TIMEOUT_MS = 60_000;

export function createSupabaseClient(url: string, publishableKey: string): Supabase {
  return createClient<Database>(url, publishableKey, {
    db: { timeout: DATABASE_TIMEOUT_MS },
    auth: {
      // By default the client accepts a session from the page address. Anyone could then send a link
      // that signs the visitor in to the sender's account and collects whatever they draw there.
      detectSessionInUrl: false,
      // Google and email links bring back a code instead. It is worthless without the secret that
      // this browser made up when the user asked for it, see completeAuthReturn.ts.
      flowType: 'pkce',
    },
  });
}

export const supabase: Supabase | null =
  env.supabaseUrl && env.supabaseAnonKey
    ? createSupabaseClient(env.supabaseUrl, env.supabaseAnonKey)
    : null;
