export interface AuthUser {
  id: string;
  email: string;

  hasPassword: boolean;
  hasGoogle: boolean;
}

export type AuthStatus = 'loading' | 'signed-out' | 'signed-in';

export type AuthPurpose = 'google' | 'confirm' | 'reset' | 'again';

export interface AuthApi {
  isAvailable: boolean;
  status: AuthStatus;
  user: AuthUser | null;

  signIn(email: string, password: string): Promise<void>;

  signUp(email: string, password: string): Promise<void>;

  signInWithGoogle(purpose: 'google' | 'again'): Promise<void>;

  finishSignIn(code: string): Promise<void>;
  sendConfirmation(email: string): Promise<void>;
  sendPasswordReset(email: string): Promise<void>;

  confirmPassword(password: string): Promise<void>;
  setPassword(password: string): Promise<void>;

  signOut(where: 'here' | 'everywhere'): Promise<void>;
}
