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
    // By default the client accepts a session from the page address. Anyone could then send a link
    // that signs the visitor in to the sender's account and collects whatever they draw there.
    // If email links are ever added, use `flowType: 'pkce'` instead of turning this back on.
    auth: { detectSessionInUrl: false },
  });
}

export const supabase: Supabase | null =
  env.supabaseUrl && env.supabaseAnonKey
    ? createSupabaseClient(env.supabaseUrl, env.supabaseAnonKey)
    : null;
