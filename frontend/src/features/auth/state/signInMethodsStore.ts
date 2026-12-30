import { useSyncExternalStore } from 'react';
import { create } from 'zustand';
import { env } from '@/config/env';

interface SignInMethodsState {
  google: boolean | null;
}

const TIMEOUT_MS = 4000;

export const useSignInMethodsStore = create<SignInMethodsState>()(() => ({ google: null }));

let isAnswered = false;

export async function loadSignInMethods(): Promise<void> {
  if (isAnswered) return;
  try {
    useSignInMethodsStore.setState({ google: await askForGoogle() });
    isAnswered = true;
  } catch {
    useSignInMethodsStore.setState({ google: false });
  }
}

function subscribeSignInMethods(onChange: () => void): () => void {
  const unsubscribe = useSignInMethodsStore.subscribe(onChange);
  if (useSignInMethodsStore.getState().google === null) void loadSignInMethods();
  return unsubscribe;
}

const selectGoogle = () => useSignInMethodsStore.getState().google;

export function useGoogleSignInEnabled(): boolean | null {
  return useSyncExternalStore(subscribeSignInMethods, selectGoogle, selectGoogle);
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
