/**
 * Reads what Google and the links in our emails put into the page address. OpenRouter comes back with a
 * `code` as well, so ours are told apart by a parameter of our own in the return address. Pure.
 */
import type { AuthPurpose } from '../model/types';

const PURPOSE_PARAM = 'auth';
const PURPOSES: readonly AuthPurpose[] = ['google', 'confirm', 'reset', 'again'];

export interface AuthReturn {
  purpose: AuthPurpose;
  /** Null when it did not work out. */
  code: string | null;
  /** What Supabase says about a failure, such as `access_denied` or `otp_expired`. */
  errorCode: string | null;
}

/** The address of the app that Supabase sends the user back to. */
export function returnAddress(purpose: AuthPurpose, appUrl: string): string {
  const url = new URL(appUrl);
  url.searchParams.set(PURPOSE_PARAM, purpose);
  return url.href;
}

/** Null when the address has nothing to do with signing in. */
export function readAuthReturn(address: string): AuthReturn | null {
  const { searchParams, hash } = new URL(address);
  const inHash = new URLSearchParams(hash.slice(1));
  const read = (name: string) => searchParams.get(name) ?? inHash.get(name);

  const supabaseError = read('error_code');
  const purpose = PURPOSES.find((known) => known === searchParams.get(PURPOSE_PARAM));
  if (!purpose) {
    // When Google took too long, Supabase has forgotten our address and uses the plain one.
    // OpenRouter reports its errors without an `error_code`.
    return supabaseError ? { purpose: 'google', code: null, errorCode: supabaseError } : null;
  }
  return {
    purpose,
    code: searchParams.get('code'),
    errorCode: supabaseError ?? read('error'),
  };
}

/**
 * Whether a complete session is in the address. The app never asks for one and does not use it, but a link
 * that someone else had Supabase send can bring one, and it must not stay where it can be copied.
 */
export function bringsSession(address: string): boolean {
  return new URLSearchParams(new URL(address).hash.slice(1)).has('access_token');
}

/** The address without what `readAuthReturn` read, so that a reload does not repeat anything. */
export function withoutAuthReturn(address: string): string {
  const url = new URL(address);
  for (const name of [PURPOSE_PARAM, 'code', 'error', 'error_code', 'error_description']) {
    url.searchParams.delete(name);
  }
  url.hash = '';
  return url.href;
}
