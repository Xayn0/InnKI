import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { env } from '@/config/env';
import type { Database } from '@/services/persistence';

export type Supabase = SupabaseClient<Database>;

const DATABASE_TIMEOUT_MS = 60_000;

export function createSupabaseClient(url: string, publishableKey: string): Supabase {
  return createClient<Database>(url, publishableKey, {
    db: { timeout: DATABASE_TIMEOUT_MS },
    auth: {
      detectSessionInUrl: false,

      flowType: 'pkce',
    },
  });
}

export const supabase: Supabase | null =
  env.supabaseUrl && env.supabaseAnonKey
    ? createSupabaseClient(env.supabaseUrl, env.supabaseAnonKey)
    : null;
