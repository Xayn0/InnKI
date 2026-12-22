/** Public types of the auth feature. */

export interface AuthUser {
  id: string;
  email: string;
}

/** `loading` lasts only while a saved session is being restored at startup. */
export type AuthStatus = 'loading' | 'signed-out' | 'signed-in';

export interface AuthApi {
  /** False when Supabase is not configured: the app is guest-only. */
  isAvailable: boolean;
  status: AuthStatus;
  user: AuthUser | null;
  /** Rejects with an AuthFailure whose message can be shown to the user. */
  signIn(email: string, password: string): Promise<void>;
  /**
   * Rejects like signIn. If the project requires email confirmation, it resolves with the status
   * still `signed-out`; the user is signed in after following the emailed link.
   */
  signUp(email: string, password: string): Promise<void>;
  signOut(): Promise<void>;
}
