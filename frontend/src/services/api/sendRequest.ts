import { env } from '@/config/env';

export interface ApiRequest {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';

  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;

  token: string | null;
}

export function sendRequest(path: string, request: ApiRequest): Promise<Response> {
  const { method = 'GET', body, headers, signal, token } = request;
  return fetch(env.apiBaseUrl + path, {
    method,
    signal,
    body: body === undefined ? undefined : JSON.stringify(body),
    headers: {
      ...(body !== undefined && { 'Content-Type': 'application/json' }),
      ...(token && { Authorization: `Bearer ${token}` }),
      ...headers,
    },
  });
}

export async function readApiError(
  response: Response,
): Promise<{ code: string; message: string } | null> {
  const body = (await response.json().catch(() => null)) as {
    error?: { code?: unknown; message?: unknown };
  } | null;
  const { code, message } = body?.error ?? {};
  return typeof code === 'string' && typeof message === 'string' ? { code, message } : null;
}
