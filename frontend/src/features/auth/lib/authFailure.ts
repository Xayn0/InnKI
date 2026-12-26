import {
  isAuthRetryableFetchError,
  isAuthSessionMissingError,
  type AuthError,
} from '@supabase/supabase-js';

export const MIN_PASSWORD_LENGTH = 8;

export type AuthFailureCode = 'email_not_confirmed' | 'sign_in_again' | 'other';

export class AuthFailure extends Error {
  readonly code: AuthFailureCode;

  constructor(message: string, options: ErrorOptions & { code?: AuthFailureCode } = {}) {
    super(message, options);
    this.name = 'AuthFailure';
    this.code = options.code ?? 'other';
  }
}

const TOO_MANY_ATTEMPTS = 'Too many attempts. Wait a few minutes and try again.';
const UNUSABLE_ADDRESS = 'This email address cannot be used. Check it for typos.';

const NO_NEW_ACCOUNT =
  'No account could be created with this email. If you already have one, sign in or reset your password.';

const MESSAGES: Record<string, string> = {
  invalid_credentials: 'Email or password is incorrect.',
  email_exists: NO_NEW_ACCOUNT,
  user_already_exists: NO_NEW_ACCOUNT,
  email_not_confirmed: 'Confirm your email first. The link is in your inbox.',
  email_address_invalid: UNUSABLE_ADDRESS,
  email_address_not_authorized: 'We cannot send emails to this address at the moment.',
  validation_failed: UNUSABLE_ADDRESS,
  weak_password: `This password is too easy to guess. Use at least ${MIN_PASSWORD_LENGTH} characters.`,
  same_password: 'This is already your password. Choose another one.',
  over_request_rate_limit: TOO_MANY_ATTEMPTS,
  over_email_send_rate_limit: TOO_MANY_ATTEMPTS,
  signup_disabled: 'New accounts cannot be created at the moment.',
  user_banned: 'This account is locked.',
};

const SIGN_IN_AGAIN = new Set(['reauthentication_needed', 'session_expired', 'session_not_found']);

export function toAuthFailure(error: AuthError): AuthFailure {
  const { code = '' } = error;
  if (isAuthRetryableFetchError(error)) return new AuthFailure(unreachable(), { cause: error });
  if (SIGN_IN_AGAIN.has(code) || isAuthSessionMissingError(error)) {
    const message = 'You signed in a while ago. Sign in again to continue.';
    return new AuthFailure(message, { cause: error, code: 'sign_in_again' });
  }
  return new AuthFailure(MESSAGES[code] ?? 'Something went wrong. Try again in a moment.', {
    cause: error,
    code: code === 'email_not_confirmed' ? 'email_not_confirmed' : 'other',
  });
}

export function explainErrorCode(code: string): string | undefined {
  return MESSAGES[code];
}

export function failureMessage(error: unknown): string {
  if (error instanceof AuthFailure) return error.message;
  console.error('Unexpected account error', error);
  return 'Something went wrong. Try again in a moment.';
}

function unreachable(): string {
  return navigator.onLine
    ? 'The account server could not be reached. Try again in a moment.'
    : 'You are offline. Connect to the internet and try again.';
}
