/** Which ways to sign in the Supabase project offers besides email. It says so publicly. */
import { create } from 'zustand';
import { env } from '@/config/env';

interface SignInMethodsState {
  /** Null while it is not known. */
  google: boolean | null;
}

/** After this, the form is shown without Google. It works just as well with an email. */
const TIMEOUT_MS = 4000;

export const useSignInMethodsStore = create<SignInMethodsState>()(() => ({ google: null }));

let isAnswered = false;

/** Asks Supabase until there was an answer. Never rejects. */
export async function loadSignInMethods(): Promise<void> {
  if (isAnswered) return;
  try {
    useSignInMethodsStore.setState({ google: await askForGoogle() });
    isAnswered = true;
  } catch {
    useSignInMethodsStore.setState({ google: false });
  }
}

async function askForGoogle(): Promise<boolean> {
  if (!env.supabaseUrl || !env.supabaseAnonKey) return false;
  const response = await fetch(`${env.supabaseUrl}/auth/v1/settings`, {
    headers: { apikey: env.supabaseAnonKey },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`Supabase answered ${response.status}`);
  const settings = (await response.json()) as { external?: { google?: boolean } };
  return settings.external?.google === true;
}
