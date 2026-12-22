/** Checks the auth form before anything is sent. */
import { MIN_PASSWORD_LENGTH } from './authFailure';

export type AuthMode = 'sign-in' | 'sign-up';

export interface CredentialErrors {
  email?: string;
  password?: string;
}

export function validateCredentials(
  mode: AuthMode,
  email: string,
  password: string,
): CredentialErrors {
  const errors: CredentialErrors = {};

  // Only catches slips. Whether the address exists is for the server to say.
  if (!/^\S+@\S+\.\S+$/.test(email)) errors.email = 'Enter an email address like name@example.com.';

  if (!password) {
    errors.password = 'Enter a password.';
  } else if (mode === 'sign-up' && password.length < MIN_PASSWORD_LENGTH) {
    errors.password = `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  }
  return errors;
}
