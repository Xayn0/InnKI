/** A stand-in for the part of the InnKI API that is about the account. */
import type { Page } from '@playwright/test';
import { API_URL } from './agentApi.ts';

const HEADERS = { 'access-control-allow-origin': '*' };

const USAGE = {
  plan: { id: 'free', name: 'Free' },
  period: { start: '2026-12-01T00:00:00+00:00', end: '2027-01-01T00:00:00+00:00' },
  aiRuns: { used: 12, limit: 100 },
  storage: { usedBytes: 5 * 1024 * 1024, limitBytes: 100 * 1024 * 1024 },
};

interface AccountApi {
  /** Addresses of the accounts that were deleted. */
  deleted: string[];
  /** While true, the server wants a new sign-in before it deletes anything. */
  isSignInTooOld: boolean;
}

export async function stubAccountApi(page: Page): Promise<AccountApi> {
  const api: AccountApi = { deleted: [], isSignInTooOld: false };
  await page.route(`${API_URL}/api/account`, async (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ headers: HEADERS, json: USAGE });
    if (api.isSignInTooOld) {
      const error = { code: 'reauthentication_required', message: 'Sign in again.' };
      return route.fulfill({ status: 403, headers: HEADERS, json: { error } });
    }
    api.deleted.push((route.request().postDataJSON() as { email: string }).email);
    await route.fulfill({ status: 204, headers: HEADERS });
  });
  return api;
}
