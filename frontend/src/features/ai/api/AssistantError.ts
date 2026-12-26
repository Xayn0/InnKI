export interface Failure {
  code: string;
  message: string;
}

export class AssistantError extends Error implements Failure {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'AssistantError';
    this.code = code;
  }
}

export function connectionError(): AssistantError {
  return navigator.onLine
    ? new AssistantError('unreachable', 'The AI server cannot be reached. Try again in a moment.')
    : new AssistantError(
        'offline',
        'You are offline. Keep writing, and ask again once you are connected.',
      );
}

export function interruptedError(): AssistantError {
  return new AssistantError(
    'interrupted',
    'The connection was lost before the answer was complete. Anything already on the canvas is kept.',
  );
}

export function toFailure(error: unknown): Failure {
  if (error instanceof AssistantError) return { code: error.code, message: error.message };
  console.error('Unexpected assistant error', error);
  return { code: 'internal_error', message: 'Something went wrong. Please try again.' };
}
