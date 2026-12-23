import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.mock('@/config/env', () => ({
  env: { supabaseUrl: 'http://supabase.test', supabaseAnonKey: 'publishable-key' },
}));

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  // The answer is remembered for as long as the app runs.
  vi.resetModules();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

it('asks once whether Google is switched on', async () => {
  fetchMock.mockImplementation(async () => Response.json({ external: { google: true } }));
  const { loadSignInMethods, useSignInMethodsStore } = await import('./signInMethodsStore');
  await loadSignInMethods();
  await loadSignInMethods();
  expect(useSignInMethodsStore.getState().google).toBe(true);
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

it('does without Google when there is no answer, and asks again the next time', async () => {
  fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  const { loadSignInMethods, useSignInMethodsStore } = await import('./signInMethodsStore');
  await loadSignInMethods();
  expect(useSignInMethodsStore.getState().google).toBe(false);

  fetchMock.mockImplementation(async () => Response.json({ external: { google: true } }));
  await loadSignInMethods();
  expect(useSignInMethodsStore.getState().google).toBe(true);
});
