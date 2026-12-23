/** Name and picture of the signed-in user. Google supplies both at the first sign-in. */
import { supabase } from '@/features/auth';
import { createAccountStore } from './createAccountStore';

export interface Profile {
  userId: string;
  name: string | null;
  avatarUrl: string | null;
}

const store = createAccountStore<Profile>(async (client, userId) => {
  const { data } = await client
    .from('profiles')
    .select('display_name, avatar_url')
    .eq('id', userId)
    .single()
    .throwOnError();
  return { userId, name: data.display_name, avatarUrl: data.avatar_url };
});

/** Null for guests, and while it is not loaded. The email is always there to show instead. */
export function useProfile(): Profile | null {
  const loaded = store.useLoaded();
  return loaded.status === 'ready' ? loaded.value : null;
}

/** An empty name removes it. Returns whether it was saved. */
export async function saveName(profile: Profile, input: string): Promise<boolean> {
  const name = input.trim() || null;
  const response = await supabase
    ?.from('profiles')
    .update({ display_name: name })
    .eq('id', profile.userId)
    .select('id');
  if (!response?.data?.length) return false;
  store.set(profile.userId, { ...profile, name });
  return true;
}
