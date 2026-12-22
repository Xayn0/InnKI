/**
 * Public API of the auth feature (Supabase email/password). See ARCHITECTURE.md §3.5.
 *
 * CONTRACT STUB: replaced by the data-layer owner.
 */
import type { ReactNode } from 'react';

export interface AuthUser {
  id: string;
  email: string;
}

export type AuthStatus = 'loading' | 'signed-out' | 'signed-in';

export interface AuthApi {
  /** False when Supabase is not configured: the app is guest-only. */
  isAvailable: boolean;
  status: AuthStatus;
  user: AuthUser | null;
  signIn(email: string, password: string): Promise<void>;
  signUp(email: string, password: string): Promise<void>;
  signOut(): Promise<void>;
}

/** stub */
export function useAuth(): AuthApi {
  return {
    isAvailable: false,
    status: 'signed-out',
    user: null,
    signIn: async () => {},
    signUp: async () => {},
    signOut: async () => {},
  };
}

/** stub: current Supabase access token (for the AI backend), or null for guests. */
export async function getAccessToken(): Promise<string | null> {
  return null;
}

/** stub: sign-in / sign-up dialog. */
export function AuthDialog(_props: { open: boolean; onOpenChange: (open: boolean) => void }): ReactNode {
  return null;
}
