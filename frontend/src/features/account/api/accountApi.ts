import { getAccessToken } from '@/features/auth';
import { readApiError, sendRequest } from '@/services/api/sendRequest';

export interface AccountUsage {
  plan: { id: string; name: string };

  period: { start: string; end: string };
  aiRuns: { used: number; limit: number | null };
  storage: { usedBytes: number; limitBytes: number | null };
}

export class AccountError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'AccountError';
    this.code = code;
  }
}

export const REAUTHENTICATION_REQUIRED = 'reauthentication_required';

export async function fetchUsage(): Promise<AccountUsage> {
  const response = await callAccount({ method: 'GET' });
  return (await response.json()) as AccountUsage;
}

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
