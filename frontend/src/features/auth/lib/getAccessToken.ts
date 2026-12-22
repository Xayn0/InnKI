import { authStore } from '../state/authStore';
import { supabase } from './supabaseClient';

/**
 * The current Supabase access token for the InnKI API, or null for guests. An expired token is
 * refreshed first, so ask for it before every request instead of keeping it.
 */
export async function getAccessToken(): Promise<string | null> {
  // Without this check, a request made while Supabase is unreachable would wait for its retries.
  if (!supabase || authStore.getState().status === 'signed-out') return null;
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}
