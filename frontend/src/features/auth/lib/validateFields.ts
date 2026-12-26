import { MIN_PASSWORD_LENGTH } from './authFailure';

export function emailProblem(email: string): string | null {
  return /^\S+@\S+\.\S+$/.test(email) ? null : 'Enter an email address like name@example.com.';
}

export function passwordProblem(password: string): string | null {
  return password ? null : 'Enter a password.';
}

export function newPasswordProblem(password: string): string | null {
  if (password.length >= MIN_PASSWORD_LENGTH) return null;
  return passwordProblem(password) ?? `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
}
