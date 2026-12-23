import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSupabaseClient } from './supabaseClient';

/** An unsigned token is enough: the client reads the claims without checking the signature. */
function fakeAccessToken(): string {
  const encode = (value: object) => btoa(JSON.stringify(value)).replace(/=+$/, '');
  const claims = { sub: 'attacker', exp: Math.floor(Date.now() / 1000) + 3600 };
  return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(claims)}.c2lnbmF0dXJl`;
}

describe('createSupabaseClient', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
    window.location.hash = '';
  });

  it('does not sign the visitor in with tokens from a link', async () => {
    const attacker = { id: 'attacker', aud: 'authenticated', email: 'attacker@example.com' };
    vi.stubGlobal('fetch', async () => Response.json(attacker));
    window.location.hash =
      `access_token=${fakeAccessToken()}&refresh_token=stolen` +
      '&expires_in=3600&token_type=bearer&type=magiclink';

    const client = createSupabaseClient('https://project.supabase.co', 'publishable-key');
    const { data } = await client.auth.getSession();

    expect(data.session).toBeNull();
  });
});
