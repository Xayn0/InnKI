import { authStore } from '../state/authStore';
import { supabase } from './supabaseClient';

export async function getAccessToken(): Promise<string | null> {
  if (!supabase || authStore.getState().status === 'signed-out') return null;
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}
