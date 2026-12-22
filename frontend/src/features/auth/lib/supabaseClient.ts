/** The app's only Supabase client, or null when Supabase is not configured. */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { env } from '@/config/env';
import type { Database } from '@/services/persistence';

export type Supabase = SupabaseClient<Database>;

/** Long enough for a large drawing on a slow connection, but a dead one still ends in an error. */
const DATABASE_TIMEOUT_MS = 60_000;

export const supabase: Supabase | null =
  env.supabaseUrl && env.supabaseAnonKey
    ? createClient<Database>(env.supabaseUrl, env.supabaseAnonKey, {
        db: { timeout: DATABASE_TIMEOUT_MS },
      })
    : null;
