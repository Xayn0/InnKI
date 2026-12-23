/** Name and picture of the signed-in user. Google supplies both at the first sign-in. */
import { useEffect } from 'react';
import { create } from 'zustand';
import { supabase, useAuth } from '@/features/auth';

export interface Profile {
  userId: string;
  name: string | null;
  avatarUrl: string | null;
}

interface ProfileState {
  profile: Profile | null;
}

export const useProfileStore = create<ProfileState>()(() => ({ profile: null }));

/** The user whose profile is being loaded, so that several components cause only one request. */
let loadingFor: string | null = null;

/** Null for guests, and while it is not loaded. The email is always there to show instead. */
export function useProfile(): Profile | null {
  const userId = useAuth().user?.id;
  const profile = useProfileStore((s) => s.profile);
  useEffect(() => {
    if (userId) void loadProfile(userId);
  }, [userId]);
  return profile?.userId === userId ? profile : null;
}

async function loadProfile(userId: string): Promise<void> {
  const isLoaded = useProfileStore.getState().profile?.userId === userId;
  if (!supabase || isLoaded || loadingFor === userId) return;
  loadingFor = userId;
  const { data } = await supabase
    .from('profiles')
    .select('display_name, avatar_url')
    .eq('id', userId)
    .maybeSingle();
  if (loadingFor === userId) loadingFor = null;
  // Without an answer, the next component that asks tries again.
  if (!data) return;
  const { display_name: name, avatar_url: avatarUrl } = data;
  useProfileStore.setState({ profile: { userId, name, avatarUrl } });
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
  useProfileStore.setState({ profile: { ...profile, name } });
  return true;
}
