/**
 * Auth state, fed by Supabase's session events (sign-in here or in another tab, token expiry,
 * sign-out). It also switches the persistence layer between guest data and the user's account,
 * so both always change together.
 */
import type { AuthError, Session, User } from '@supabase/supabase-js';
import { createStore } from 'zustand/vanilla';
import { connectAccount, disconnectAccount } from '@/services/persistence';
import { AuthFailure, toAuthFailure } from '../lib/authFailure';
import { returnAddress } from '../lib/authReturn';
import { supabase, type Supabase } from '../lib/supabaseClient';
import type { AuthApi, AuthPurpose, AuthUser } from '../model/types';

/**
 * How long startup waits for a saved session. Supabase keeps retrying an expired one for much
 * longer when it is unreachable; until it succeeds, the app is usable as a guest.
 */
const RESTORE_TIMEOUT_MS = 4000;

export const authStore = createAuthStore(supabase);

export function createAuthStore(client: Supabase | null) {
  return createStore<AuthApi>()((set, get) => {
    /** Holds back "signed out" while a code is exchanged, or the guest's documents would flash by. */
    let isFinishingSignIn = false;

    const applySession = (session: Session | null) => {
      const { status, user } = get();
      const nextUser = session && toAuthUser(session.user);
      // Token refreshes also arrive here. They must not reset the repositories.
      if (status !== 'loading' && user?.id === nextUser?.id) {
        if (!isSameUser(user, nextUser)) set({ user: nextUser });
        return;
      }

      if (client && nextUser) {
        connectAccount(client, nextUser.id);
        set({ status: 'signed-in', user: nextUser });
      } else {
        disconnectAccount();
        set({ status: 'signed-out', user: null });
      }
    };

    if (client) {
      client.auth.onAuthStateChange((_event, session) => {
        if (session || !isFinishingSignIn) applySession(session);
      });
      setTimeout(() => {
        if (get().status === 'loading') applySession(null);
      }, RESTORE_TIMEOUT_MS);
    }

    return {
      isAvailable: client !== null,
      status: client ? 'loading' : 'signed-out',
      user: null,

      async signIn(email, password) {
        check(await requireClient(client).auth.signInWithPassword({ email, password }));
      },

      async signUp(email, password) {
        const options = { emailRedirectTo: returnTo('confirm') };
        check(await requireClient(client).auth.signUp({ email, password, options }));
      },

      async signInWithGoogle(purpose) {
        const { auth } = requireClient(client);
        // The browser would show its own error page in place of the app.
        if (!navigator.onLine) {
          throw new AuthFailure('You are offline. Connect to the internet and try again.');
        }
        check(
          await auth.signInWithOAuth({
            provider: 'google',
            options: {
              redirectTo: returnTo(purpose),
              // Otherwise Google picks the last account by itself, also on a shared device.
              queryParams: { prompt: 'select_account' },
            },
          }),
        );
      },

      async finishSignIn(code) {
        const { auth } = requireClient(client);
        isFinishingSignIn = true;
        const { error } = await auth.exchangeCodeForSession(code);
        isFinishingSignIn = false;
        if (!error) return;
        // Whoever was signed in before still is.
        if (get().status === 'loading') applySession((await auth.getSession()).data.session);
        throw toAuthFailure(error);
      },

      async sendConfirmation(email) {
        const options = { emailRedirectTo: returnTo('confirm') };
        check(await requireClient(client).auth.resend({ type: 'signup', email, options }));
      },

      async sendPasswordReset(email) {
        const { auth } = requireClient(client);
        check(await auth.resetPasswordForEmail(email, { redirectTo: returnTo('reset') }));
      },

      async confirmPassword(password) {
        const { auth } = requireClient(client);
        const { error } = await auth.signInWithPassword({
          email: get().user?.email ?? '',
          password,
        });
        if (error?.code === 'invalid_credentials') {
          throw new AuthFailure('This password is not correct.', { cause: error });
        }
        check({ error });
      },

      async setPassword(password) {
        // Supabase does not tell whether an account that began with Google has a password by now.
        const data = { has_password: true };
        check(await requireClient(client).auth.updateUser({ password, data }));
      },

      async signOut(where) {
        if (!client) return;
        if (where === 'here') {
          // Works without a connection. An error then only means that the server was not told, which
          // the user can do nothing about.
          await client.auth.signOut({ scope: 'local' });
        } else {
          check(await client.auth.signOut({ scope: 'global' }));
        }
      },
    };
  });
}

function toAuthUser({ id, email = '', app_metadata, user_metadata }: User): AuthUser {
  const providers: unknown[] = Array.isArray(app_metadata.providers) ? app_metadata.providers : [];
  return {
    id,
    email,
    hasPassword: providers.includes('email') || user_metadata.has_password === true,
    hasGoogle: providers.includes('google'),
  };
}

function isSameUser(a: AuthUser | null, b: AuthUser | null): boolean {
  return (
    a?.id === b?.id &&
    a?.email === b?.email &&
    a?.hasPassword === b?.hasPassword &&
    a?.hasGoogle === b?.hasGoogle
  );
}

function returnTo(purpose: AuthPurpose): string {
  return returnAddress(purpose, window.location.origin + import.meta.env.BASE_URL);
}

function check({ error }: { error: AuthError | null }): void {
  if (error) throw toAuthFailure(error);
}

function requireClient(client: Supabase | null): Supabase {
  if (!client) throw new AuthFailure('Accounts are not available in this version of the app.');
  return client;
}
