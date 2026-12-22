/** Translates Supabase auth errors into messages for users. */
import { isAuthRetryableFetchError, type AuthError } from '@supabase/supabase-js';

export const MIN_PASSWORD_LENGTH = 8;

/** A failed sign-in or sign-up. `message` is written for users and can be shown as is. */
export class AuthFailure extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'AuthFailure';
  }
}

const MESSAGES: Record<string, string> = {
  invalid_credentials: 'Email or password is incorrect.',
  email_exists: 'There is already an account with this email. Sign in instead.',
  user_already_exists: 'There is already an account with this email. Sign in instead.',
  email_not_confirmed: 'Confirm your email first. The link is in your inbox.',
  email_address_invalid: 'This email address cannot be used. Check it for typos.',
  validation_failed: 'This email address cannot be used. Check it for typos.',
  weak_password: `This password is too easy to guess. Use at least ${MIN_PASSWORD_LENGTH} characters.`,
  over_request_rate_limit: 'Too many attempts. Wait a few minutes and try again.',
  over_email_send_rate_limit: 'Too many attempts. Wait a few minutes and try again.',
  signup_disabled: 'New accounts cannot be created at the moment.',
  user_banned: 'This account is locked.',
};

export function toAuthFailure(error: AuthError): AuthFailure {
  const message = isAuthRetryableFetchError(error)
    ? 'The account server could not be reached. Check your connection and try again.'
    : (MESSAGES[error.code ?? ''] ?? 'Something went wrong. Try again in a moment.');
  return new AuthFailure(message, { cause: error });
}
