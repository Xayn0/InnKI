/** One place for calls to the InnKI API: base URL, sign-in token and error handling. */
import { env } from '@/config/env';
import { getAccessToken } from '@/features/auth';
import { AssistantError, connectionError } from './AssistantError';

interface ApiRequest {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  /** Sent as JSON. */
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  /** Leaves out the sign-in token. */
  asGuest?: boolean;
}

/** Resolves with a successful response. Rejects with an AssistantError, or when aborted. */
export async function requestApi(path: string, request: ApiRequest = {}): Promise<Response> {
  const { method = 'GET', body, headers, signal, asGuest = false } = request;
  const token = asGuest ? null : await getAccessToken();
  let response: Response;
  try {
    response = await fetch(env.apiBaseUrl + path, {
      method,
      signal,
      body: body === undefined ? undefined : JSON.stringify(body),
      headers: {
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
        ...(token && { Authorization: `Bearer ${token}` }),
        ...headers,
      },
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw connectionError();
  }
  if (!response.ok) throw await readError(response);
  return response;
}

async function readError(response: Response): Promise<AssistantError> {
  if (response.status === 413) {
    return new AssistantError(
      'too_large',
      'This part of the canvas is too large to send. Zoom in or select less, then ask again.',
    );
  }
  // The backend answers every error with this shape. Proxies in front of it may not.
  const body = (await response.json().catch(() => null)) as {
    error?: { code?: unknown; message?: unknown };
  } | null;
  const { code, message } = body?.error ?? {};
  if (code === 'invalid_token') {
    return new AssistantError(code, 'Your sign-in has expired. Sign in again to continue.');
  }
  if (response.status === 429 && typeof message === 'string') {
    // InnKI's own limit. `rate_limited` stands for busy models, which another account gets around.
    return new AssistantError('too_many_requests', message);
  }
  if (typeof code === 'string' && typeof message === 'string') {
    return new AssistantError(code, message);
  }
  return new AssistantError(
    'server_error',
    `The AI server had a problem (${response.status}). Try again in a moment.`,
  );
}
