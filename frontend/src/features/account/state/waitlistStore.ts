import { supabase } from '@/features/auth';
import { createAccountStore } from './createAccountStore';

type JoinedAt = string | null;

const UNIQUE_VIOLATION = '23505';

const store = createAccountStore<JoinedAt>(async (client, userId) => {
  const { data } = await client
    .from('pro_waitlist')
    .select('joined_at')
    .eq('user_id', userId)
    .maybeSingle()
    .throwOnError();
  return data?.joined_at ?? null;
});

export const useWaitlist = store.useLoaded;

export async function joinWaitlist(userId: string): Promise<boolean> {
  const response = await supabase
    ?.from('pro_waitlist')
    .insert({ user_id: userId })
    .select('joined_at');
  const joinedAt = response?.data?.[0]?.joined_at;

  if (!joinedAt && response?.error?.code !== UNIQUE_VIOLATION) return false;
  store.set(userId, joinedAt ?? new Date().toISOString());
  return true;
}

export async function leaveWaitlist(userId: string): Promise<boolean> {
  const response = await supabase?.from('pro_waitlist').delete().eq('user_id', userId);
  if (!response || response.error) return false;
  store.set(userId, null);
  return true;
}
