/** Calls to the InnKI API for the assistant, with errors in words that fit it. */
import { getAccessToken } from '@/features/auth';
import { readApiError, sendRequest, type ApiRequest } from '@/services/api/sendRequest';
import { AssistantError, connectionError } from './AssistantError';

interface AssistantRequest extends Omit<ApiRequest, 'token'> {
  /** Leaves out the sign-in token. */
  asGuest?: boolean;
}

/** Resolves with a successful response. Rejects with an AssistantError, or when aborted. */
export async function requestApi(path: string, request: AssistantRequest = {}): Promise<Response> {
  const { asGuest = false, ...options } = request;
  const token = asGuest ? null : await getAccessToken();
  let response: Response;
  try {
    response = await sendRequest(path, { ...options, token });
  } catch (error) {
    if (options.signal?.aborted) throw error;
    throw connectionError();
  }
  if (!response.ok) throw await readError(response);
  return response;
}

async function readError(response: Response): Promise<AssistantError> {
  if (response.status === 413) {
    return new AssistantError(
      'too_large',
      'This part of the canvas is too large to send. Zoom in, select less or remove other notes, then ask again.',
    );
  }
  const error = await readApiError(response);
  if (!error) {
    return new AssistantError(
      'server_error',
      `The AI server had a problem (${response.status}). Try again in a moment.`,
    );
  }
  if (error.code === 'invalid_token') {
    return new AssistantError(error.code, 'Your sign-in has expired. Sign in again to continue.');
  }
  if (response.status === 429 && error.code === 'rate_limited') {
    // InnKI's own limit. `rate_limited` stands for busy models, which another account gets around.
    return new AssistantError('too_many_requests', error.message);
  }
  return new AssistantError(error.code, error.message);
}
