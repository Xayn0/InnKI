import { describe, expect, it } from 'vitest';
import { readAuthReturn, returnAddress, withoutAuthReturn } from './authReturn';

const APP = 'https://xayn0.github.io/InnKI/';

describe('readAuthReturn', () => {
  it('recognizes what it asked for', () => {
    const address = `${returnAddress('reset', APP)}&code=abc`;
    expect(readAuthReturn(address)).toEqual({ purpose: 'reset', code: 'abc', errorCode: null });
  });

  it('leaves everything else alone, such as the code from OpenRouter', () => {
    expect(readAuthReturn(APP)).toBeNull();
    expect(readAuthReturn(`${APP}?code=abc&state=xyz`)).toBeNull();
    expect(readAuthReturn(`${APP}?error=access_denied`)).toBeNull();
    expect(readAuthReturn(`${APP}?auth=unknown&code=abc`)).toBeNull();
  });

  it('never reads a session', () => {
    expect(readAuthReturn(`${APP}#access_token=stolen&refresh_token=stolen`)).toBeNull();
  });

  it.each([
    ['cancelling at Google', '?auth=google&error=access_denied', 'google', 'access_denied'],
    [
      'an expired link',
      '?auth=confirm&error=access_denied&error_code=otp_expired',
      'confirm',
      'otp_expired',
    ],
    ['an error in the hash', '?auth=reset#error_code=otp_expired', 'reset', 'otp_expired'],
    ['an attempt Supabase forgot', '?error_code=bad_oauth_state', 'google', 'bad_oauth_state'],
  ])('reads the reason for %s', (_, query, purpose, errorCode) => {
    expect(readAuthReturn(APP + query)).toEqual({ purpose, code: null, errorCode });
  });
});

it('removes only what belongs to the sign-in from the address', () => {
  const address = `${APP}?auth=google&code=abc&error=x&error_code=y&error_description=z&other=1#error=x`;
  expect(withoutAuthReturn(address)).toBe(`${APP}?other=1`);
});
