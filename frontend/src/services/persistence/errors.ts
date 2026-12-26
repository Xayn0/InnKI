export type PersistenceErrorCode =
  'not-found' | 'invalid-move' | 'file-rejected' | 'network' | 'unavailable' | 'unexpected';

export class PersistenceError extends Error {
  readonly code: PersistenceErrorCode;

  constructor(code: PersistenceErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'PersistenceError';
    this.code = code;
  }
}

export function historyUnavailable(cause: unknown): PersistenceError {
  const message = 'Version history and Recently deleted are not available right now.';
  return new PersistenceError('unavailable', message, { cause });
}

export function noRoomInTrash(cause: unknown): PersistenceError {
  const message = 'Recently deleted has no room for this. You can delete something there first.';
  return new PersistenceError('unavailable', message, { cause });
}
