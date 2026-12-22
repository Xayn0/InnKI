/**
 * Auth state, fed by Supabase's session events (sign-in here or in another tab, token expiry,
 * sign-out). It also switches the persistence layer between guest data and the user's account,
 * so both always change together.
 */
import type { Session } from '@supabase/supabase-js';
import { createStore } from 'zustand/vanilla';
import { connectAccount, disconnectAccount } from '@/services/persistence';
import { AuthFailure, toAuthFailure } from '../lib/authFailure';
import { supabase, type Supabase } from '../lib/supabaseClient';
import type { AuthApi } from '../model/types';

/**
 * How long startup waits for a saved session. Supabase keeps retrying an expired one for much
 * longer when it is unreachable; until it succeeds, the app is usable as a guest.
 */
const RESTORE_TIMEOUT_MS = 4000;

export const authStore = createAuthStore(supabase);

export function createAuthStore(client: Supabase | null) {
  return createStore<AuthApi>()((set, get) => {
    const applySession = (session: Session | null) => {
      const { status, user } = get();
      const nextUser = session && { id: session.user.id, email: session.user.email ?? '' };
      // Token refreshes also arrive here. They must not reset the repositories.
      if (status !== 'loading' && user?.id === nextUser?.id) return;

      if (client && nextUser) {
        connectAccount(client, nextUser.id);
        set({ status: 'signed-in', user: nextUser });
      } else {
        disconnectAccount();
        set({ status: 'signed-out', user: null });
      }
    };

    if (client) {
      client.auth.onAuthStateChange((_event, session) => applySession(session));
      setTimeout(() => {
        if (get().status === 'loading') applySession(null);
      }, RESTORE_TIMEOUT_MS);
    }

    return {
      isAvailable: client !== null,
      status: client ? 'loading' : 'signed-out',
      user: null,

      async signIn(email, password) {
        const { error } = await requireClient(client).auth.signInWithPassword({ email, password });
        if (error) throw toAuthFailure(error);
      },

      async signUp(email, password) {
        const { error } = await requireClient(client).auth.signUp({
          email,
          password,
          options: { emailRedirectTo: window.location.origin + import.meta.env.BASE_URL },
        });
        if (error) throw toAuthFailure(error);
      },

      async signOut() {
        // "local" signs out this device only, and works without a connection. An error then only
        // means that the server was not told, which the user can do nothing about.
        await client?.auth.signOut({ scope: 'local' });
      },
    };
  });
}

function requireClient(client: Supabase | null): Supabase {
  if (!client) throw new AuthFailure('Accounts are not available in this version of the app.');
  return client;
}
