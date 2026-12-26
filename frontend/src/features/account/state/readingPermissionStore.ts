import { supabase } from '@/features/auth';
import { READING_TEXT_VERSION } from '../lib/readingText';
import { createAccountStore } from './createAccountStore';

export interface ReadingPermission {
  isGranted: boolean;

  answeredAt: string;
}

const store = createAccountStore<ReadingPermission | null>(async (client, userId) => {
  const { data } = await client
    .from('reading_permissions')
    .select('is_granted, answered_at, text_version')
    .eq('user_id', userId)
    .maybeSingle()
    .throwOnError();
  if (!data || data.text_version < READING_TEXT_VERSION) return null;
  return { isGranted: data.is_granted, answeredAt: data.answered_at };
});

export const useReadingPermission = store.useLoaded;

export async function saveReadingPermission(userId: string, isGranted: boolean): Promise<boolean> {
  const response = await supabase
    ?.from('reading_permissions')

    .upsert({ is_granted: isGranted, text_version: READING_TEXT_VERSION })
    .select('answered_at');
  const saved = response?.data?.[0];
  if (!saved) return false;
  store.set(userId, { isGranted, answeredAt: saved.answered_at });
  return true;
}
