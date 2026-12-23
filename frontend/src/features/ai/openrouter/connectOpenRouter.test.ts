import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useConnectionStore } from '../state/connectionStore';
import { completeOpenRouterConnection } from './connectOpenRouter';
import { codeChallenge, randomToken } from './pkce';

vi.mock('@/features/auth', () => ({ getAccessToken: async () => null }));

const PENDING_KEY = 'innki.openrouter.pending';
const KEY = 'sk-or-v1-secret';

function returnFromOpenRouter(query: string, startedAt = Date.now()) {
  const pending = { verifier: 'the-verifier', state: 'the-state', startedAt };
  sessionStorage.setItem(PENDING_KEY, JSON.stringify(pending));
  window.history.replaceState(null, '', `/${query}`);
}

const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => Response.json({ key: KEY }));

beforeEach(() => {
  fetchMock.mockClear();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  sessionStorage.clear();
  window.history.replaceState(null, '', '/');
  useConnectionStore.setState({ stored: [], tabKeys: {} });
});

describe('PKCE', () => {
  it('derives the S256 challenge from the example in RFC 7636', async () => {
    const challenge = await codeChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk');
    expect(challenge).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  });

  it('creates verifiers of the required length and alphabet', () => {
    expect(randomToken()).toMatch(/^[\w-]{43}$/);
    expect(randomToken()).not.toBe(randomToken());
  });
});

describe('completeOpenRouterConnection', () => {
  it('exchanges the code, cleans the URL and keeps the key out of browser storage', async () => {
    returnFromOpenRouter('?code=abc&state=the-state&other=1');
    await completeOpenRouterConnection();

    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1].body))).toEqual({
      code: 'abc',
      code_verifier: 'the-verifier',
      code_challenge_method: 'S256',
    });
    expect(useConnectionStore.getState().tabKeys).toEqual({
      openrouter: { provider: 'openrouter', apiKey: KEY },
    });
    expect(window.location.search).toBe('?other=1');
    expect(JSON.stringify([{ ...localStorage }, { ...sessionStorage }])).not.toContain(KEY);
  });

  it('uses each attempt only once', async () => {
    returnFromOpenRouter('?code=abc&state=the-state');
    await completeOpenRouterConnection();
    await completeOpenRouterConnection();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['the state does not match', '?code=abc&state=forged', Date.now()],
    ['there is no state, as in a Supabase link', '?code=abc', Date.now()],
    ['the attempt is too old', '?code=abc&state=the-state', Date.now() - 11 * 60 * 1000],
  ])('leaves the code alone when %s', async (_, query, startedAt) => {
    returnFromOpenRouter(query, startedAt);
    await completeOpenRouterConnection();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(window.location.search).toBe(query);
  });

  it('survives a failed exchange', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ error: {} }, { status: 400 }));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    returnFromOpenRouter('?code=abc&state=the-state');
    await completeOpenRouterConnection();
    expect(useConnectionStore.getState().tabKeys).toEqual({});
  });
});
