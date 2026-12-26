import type { AuthPurpose } from '../model/types';

const PURPOSE_PARAM = 'auth';
const PURPOSES: readonly AuthPurpose[] = ['google', 'confirm', 'reset', 'again'];

export interface AuthReturn {
  purpose: AuthPurpose;

  code: string | null;

  errorCode: string | null;
}

export function returnAddress(purpose: AuthPurpose, appUrl: string): string {
  const url = new URL(appUrl);
  url.searchParams.set(PURPOSE_PARAM, purpose);
  return url.href;
}

export function readAuthReturn(address: string): AuthReturn | null {
  const { searchParams, hash } = new URL(address);
  const inHash = new URLSearchParams(hash.slice(1));
  const read = (name: string) => searchParams.get(name) ?? inHash.get(name);

  const supabaseError = read('error_code');
  const purpose = PURPOSES.find((known) => known === searchParams.get(PURPOSE_PARAM));
  if (!purpose) {
    return supabaseError ? { purpose: 'google', code: null, errorCode: supabaseError } : null;
  }
  return {
    purpose,
    code: searchParams.get('code'),
    errorCode: supabaseError ?? read('error'),
  };
}

export function bringsSession(address: string): boolean {
  return new URLSearchParams(new URL(address).hash.slice(1)).has('access_token');
}

export function withoutAuthReturn(address: string): string {
  const url = new URL(address);
  for (const name of [PURPOSE_PARAM, 'code', 'error', 'error_code', 'error_description']) {
    url.searchParams.delete(name);
  }
  url.hash = '';
  return url.href;
}
