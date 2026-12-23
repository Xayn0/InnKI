import { createClient } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getRepositories, type Database } from '@/services/persistence';
import { createAuthStore } from './authStore';

const ACCOUNT = { id: '6f0c8f0e-2f0a-4c43-9d0a-0a3d8f0c1b11', email: 'ada@example.com' };
const USER = { ...ACCOUNT, hasPassword: true, hasGoogle: false };
/** Fresh for every test: clients with the same key share their session across tabs. */
let storageKey: string;

/** Answers the client's requests like the Supabase auth server would. */
const server = vi.fn<(path: string) => Response>();

function createTestStore() {
  const client = createClient<Database>('http://supabase.test', 'publishable-key', {
    auth: { storageKey, flowType: 'pkce', detectSessionInUrl: false },
    global: {
      fetch: async (input) => {
        const { pathname, search } = new URL(input instanceof Request ? input.url : input);
        return server(pathname + search);
      },
    },
  });
  return createAuthStore(client);
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'X-Supabase-Api-Version': '2024-01-01' },
  });
}

function session(expiresInSeconds: number, account: object = {}) {
  const expiresAt = Math.floor(Date.now() / 1000) + expiresInSeconds;
  const encode = (part: object) => btoa(JSON.stringify(part)).replace(/=+$/, '');
  return {
    access_token: `${encode({ alg: 'HS256' })}.${encode({ sub: USER.id, exp: expiresAt })}.c2ln`,
    refresh_token: 'refresh-token',
    token_type: 'bearer',
    expires_in: expiresInSeconds,
    expires_at: expiresAt,
    user: {
      ...ACCOUNT,
      aud: 'authenticated',
      app_metadata: { providers: ['email'] },
      user_metadata: {},
      created_at: '',
      ...account,
    },
  };
}

async function settled(store: ReturnType<typeof createAuthStore>) {
  await vi.waitFor(() => expect(store.getState().status).not.toBe('loading'));
}

beforeEach(() => {
  storageKey = crypto.randomUUID();
  server.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('authStore', () => {
  it('is a signed-out guest when Supabase is not configured', async () => {
    const store = createAuthStore(null);

    expect(store.getState()).toMatchObject({ isAvailable: false, status: 'signed-out' });
    await expect(store.getState().signIn('a@b.co', 'password')).rejects.toThrow('not available');
  });

  it('switches to the account on sign-in, and back to local data on sign-out', async () => {
    const store = createTestStore();
    await settled(store);
    expect(getRepositories().mode).toBe('local');

    server.mockImplementation(() => json(200, session(3600)));
    await store.getState().signIn(USER.email, 'password');
    expect(store.getState()).toMatchObject({ status: 'signed-in', user: USER });
    expect(getRepositories().mode).toBe('cloud');

    // Signing out must work without a connection too.
    server.mockImplementation(() => {
      throw new TypeError('Failed to fetch');
    });
    await store.getState().signOut('here');
    expect(store.getState()).toMatchObject({ status: 'signed-out', user: null });
    expect(getRepositories().mode).toBe('local');
  });

  it('restores a saved session without asking the server', async () => {
    localStorage.setItem(storageKey, JSON.stringify(session(3600)));
    const store = createTestStore();
    await settled(store);

    expect(store.getState()).toMatchObject({ status: 'signed-in', user: USER });
    expect(server).not.toHaveBeenCalled();
  });

  it('starts as a guest when an expired session cannot be refreshed in time', async () => {
    vi.useFakeTimers();
    localStorage.setItem(storageKey, JSON.stringify(session(-60)));
    server.mockImplementation(() => {
      throw new TypeError('Failed to fetch');
    });
    const store = createTestStore();
    await vi.advanceTimersByTimeAsync(1000);
    expect(store.getState().status).toBe('loading');

    await vi.advanceTimersByTimeAsync(4000);

    expect(store.getState().status).toBe('signed-out');
    expect(localStorage.getItem(storageKey)).not.toBeNull();
  });

  it('stays signed in when signing out everywhere fails', async () => {
    localStorage.setItem(storageKey, JSON.stringify(session(3600)));
    const store = createTestStore();
    await settled(store);
    server.mockImplementation(() => json(503, {}));

    await expect(store.getState().signOut('everywhere')).rejects.toThrow('could not be reached');
    expect(store.getState().status).toBe('signed-in');
  });

  it('does not show the guest while the code from Google is exchanged', async () => {
    localStorage.setItem(`${storageKey}-code-verifier`, JSON.stringify('the-secret'));
    const google = { app_metadata: { providers: ['google'] } };
    server.mockImplementation(() => json(200, session(3600, google)));
    const store = createTestStore();
    const seen: string[] = [];
    store.subscribe(({ status }) => seen.push(status));

    await store.getState().finishSignIn('the-code');

    expect(seen).toEqual(['signed-in']);
    expect(store.getState().user).toMatchObject({ hasGoogle: true, hasPassword: false });
  });

  it('refuses a code that this browser did not ask for', async () => {
    const store = createTestStore();
    await expect(store.getState().finishSignIn('from-an-attacker')).rejects.toThrow();
    expect(store.getState().status).toBe('signed-out');
    expect(server).not.toHaveBeenCalled();
  });

  it('knows that an account which began with Google has a password by now', async () => {
    const google = { app_metadata: { providers: ['google'] } };
    localStorage.setItem(storageKey, JSON.stringify(session(3600, google)));
    const store = createTestStore();
    await settled(store);
    const { user } = session(3600, { ...google, user_metadata: { has_password: true } });
    server.mockImplementation(() => json(200, user));

    await store.getState().setPassword('correct horse');
    expect(store.getState().user).toMatchObject({ hasGoogle: true, hasPassword: true });
  });

  it('stays signed out after sign-up when the email must be confirmed', async () => {
    const store = createTestStore();
    await settled(store);
    server.mockImplementation(() => json(200, session(3600).user));

    await store.getState().signUp(USER.email, 'password');

    expect(store.getState().status).toBe('signed-out');
  });

  it.each([
    [400, 'invalid_credentials', 'Email or password is incorrect.'],
    [429, 'over_request_rate_limit', 'Too many attempts. Wait a few minutes and try again.'],
    [422, 'conflict', 'Something went wrong. Try again in a moment.'],
    [503, 'unavailable', 'The account server could not be reached.'],
  ])('explains a %i %s error in plain language', async (status, code, message) => {
    const store = createTestStore();
    await settled(store);
    server.mockImplementation(() => json(status, { code, message: 'raw server text' }));

    await expect(store.getState().signIn(USER.email, 'nope')).rejects.toThrow(message);
  });
});
