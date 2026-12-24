/** Repository failures that callers can tell apart, independent of the storage behind them. */

export type PersistenceErrorCode =
  /** The document, folder or file does not exist (any more). */
  | 'not-found'
  /** A folder was moved into itself or one of its subfolders. */
  | 'invalid-move'
  /** The file is too large or of a type we do not store. */
  | 'file-rejected'
  /** The server could not be reached. Retrying later may work. */
  | 'network'
  /** Version history and Recently deleted cannot be used here, or have no room left. */
  | 'unavailable'
  | 'unexpected';

/** `message` is written for users and can be shown as is. */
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
