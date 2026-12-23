/** Public types of the auth feature. */

export interface AuthUser {
  id: string;
  email: string;
  /** How the user can sign in. An account can have both ways. */
  hasPassword: boolean;
  hasGoogle: boolean;
}

/** `loading` lasts only while a saved session is being restored or a sign-in is being finished. */
export type AuthStatus = 'loading' | 'signed-out' | 'signed-in';

/**
 * Why the user leaves the page and comes back to it: to sign in with Google, to confirm an email
 * address, to reset a password, or to prove once more that it is them (`again`).
 */
export type AuthPurpose = 'google' | 'confirm' | 'reset' | 'again';

/** Every action rejects with an AuthFailure whose message can be shown to the user. */
export interface AuthApi {
  /** False when Supabase is not configured: the app is guest-only. */
  isAvailable: boolean;
  status: AuthStatus;
  user: AuthUser | null;

  signIn(email: string, password: string): Promise<void>;
  /**
   * If the email has to be confirmed first, it resolves with the status still `signed-out`. The same
   * happens when the address already has an account, which only its owner may learn.
   */
  signUp(email: string, password: string): Promise<void>;
  /** Leaves the page for Google. The user comes back with a code, see completeAuthReturn.ts. */
  signInWithGoogle(purpose: 'google' | 'again'): Promise<void>;
  /** Exchanges the code from Google or an email link. Works only in the browser that asked for it. */
  finishSignIn(code: string): Promise<void>;
  sendConfirmation(email: string): Promise<void>;
  sendPasswordReset(email: string): Promise<void>;

  /** Signs in anew, because the server allows some changes only shortly after signing in. */
  confirmPassword(password: string): Promise<void>;
  setPassword(password: string): Promise<void>;
  /** On this device only, it also works without a connection. */
  signOut(where: 'here' | 'everywhere'): Promise<void>;
}
