/** What the InnKI API knows about the account: its plan, what is used of it, and its deletion. */
import { getAccessToken } from '@/features/auth';
import { readApiError, sendRequest } from '@/services/api/sendRequest';

/** Mirrors GET /api/account of the backend. A limit of null means unlimited. */
export interface AccountUsage {
  plan: { id: string; name: string };
  /** The month that is counted, as ISO dates. The allowance renews at its end. */
  period: { start: string; end: string };
  aiRuns: { used: number; limit: number | null };
  storage: { usedBytes: number; limitBytes: number | null };
}

/** `message` is written for users and can be shown as is. */
export class AccountError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'AccountError';
    this.code = code;
  }
}

/** The server wants a sign-in of the last minutes before it deletes anything. */
export const REAUTHENTICATION_REQUIRED = 'reauthentication_required';

export async function fetchUsage(): Promise<AccountUsage> {
  const response = await callAccount({ method: 'GET' });
  return (await response.json()) as AccountUsage;
}

/** Deletes the account and all that belongs to it. `email` has to be its address. */
export async function deleteAccount(email: string): Promise<void> {
  await callAccount({ method: 'DELETE', body: { email } });
}

async function callAccount(request: {
  method: 'GET' | 'DELETE';
  body?: object;
}): Promise<Response> {
  const token = await getAccessToken();
  const response = await sendRequest('/api/account', { ...request, token }).catch(() => {
    throw new AccountError('unreachable', 'The server cannot be reached. Check your connection.');
  });
  if (response.ok) return response;
  const error = await readApiError(response);
  throw new AccountError(
    error?.code ?? 'server_error',
    error?.message ?? 'The server had a problem. Try again in a moment.',
  );
}
