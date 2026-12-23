/** Whether the signed-in user is on the waitlist for the Pro plan. */
import { supabase } from '@/features/auth';
import { createAccountStore } from './createAccountStore';

/** Since when, as an ISO date. Null: not on the list. */
type JoinedAt = string | null;

/** The code of Postgres for a row that exists already. */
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

/** Returns whether the user is on the list now. */
export async function joinWaitlist(userId: string): Promise<boolean> {
  const response = await supabase
    ?.from('pro_waitlist')
    .insert({ user_id: userId })
    .select('joined_at');
  const joinedAt = response?.data?.[0]?.joined_at;
  // They may have joined on another device meanwhile.
  if (!joinedAt && response?.error?.code !== UNIQUE_VIOLATION) return false;
  store.set(userId, joinedAt ?? new Date().toISOString());
  return true;
}

/** Returns whether the user is off the list now. */
export async function leaveWaitlist(userId: string): Promise<boolean> {
  const response = await supabase?.from('pro_waitlist').delete().eq('user_id', userId);
  if (!response || response.error) return false;
  store.set(userId, null);
  return true;
}
