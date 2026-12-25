/** Turns Supabase error results into PersistenceErrors. */
import {
  historyUnavailable,
  noRoomInTrash,
  PersistenceError,
  type PersistenceErrorCode,
} from '../errors';

/** The parts of a PostgREST response we look at. Its `status` is 0 when no response arrived. */
interface DatabaseResponse<T> {
  data: T | null;
  error: { code: string; message: string } | null;
  status: number;
}

/** A Storage error. It has no status when no response arrived. */
type AssetFailure = Error & { status?: number; statusCode?: string };

const POSTGRES_FOREIGN_KEY_VIOLATION = '23503';

/** What supabase/migrations refuse, by a part of the message from Postgres. */
const REFUSALS: ReadonlyArray<[part: string, code: PersistenceErrorCode, message: string]> = [
  ['item_not_found', 'not-found', 'This is no longer there.'],
  ['moved into itself', 'invalid-move', 'A folder cannot be moved into itself.'],
  [
    'documents_content_size',
    'unexpected',
    'This document is too large for your account. Continue in a new draft, or delete parts of it.',
  ],
  ['study_limit', 'unexpected', 'Your account has no room for more study sessions.'],
  [
    'documents_limit',
    'unexpected',
    'Your account has no room for more drafts. Delete some that you no longer need, then try again.',
  ],
];

/** Returns the data of a database response, or throws its error as a PersistenceError. */
export function unwrap<T>(response: DatabaseResponse<T>): T {
  throwIfFailed(response);
  if (response.data === null) throw unexpectedError({});
  return response.data;
}

/** For requests that return nothing. */
export function throwIfFailed({ error, status }: DatabaseResponse<unknown>): void {
  if (!error) return;
  const options = { cause: error };
  if (isUnreachable(status)) throw networkError(options);
  // The app can be newer than the database. Only version history and Recently deleted expect that.
  if (status === 404) throw historyUnavailable(error);
  if (error.message.includes('trash_limit')) throw noRoomInTrash(error);
  if (error.code === POSTGRES_FOREIGN_KEY_VIOLATION) {
    throw new PersistenceError('not-found', 'This folder no longer exists.', options);
  }
  const refusal = REFUSALS.find(([part]) => error.message.includes(part));
  if (refusal) throw new PersistenceError(refusal[1], refusal[2], options);
  if (status === 401) {
    throw new PersistenceError('unexpected', 'Your session has expired. Sign in again.', options);
  }
  throw unexpectedError(options);
}

export function toAssetError(error: AssetFailure): PersistenceError {
  const options = { cause: error };
  // Storage reports the specific status in the body (`statusCode`) and often a plain 400 in the
  // HTTP status.
  switch (error.statusCode) {
    case '403':
      // The policies let users write to their own files until they reach the limit.
      return new PersistenceError(
        'file-rejected',
        'The storage of your account is full. Delete documents you no longer need, then try again.',
        options,
      );
    case '404':
      return new PersistenceError('not-found', 'This file is no longer available.', options);
    case '413':
      return new PersistenceError('file-rejected', 'Files can be at most 50 MB.', options);
    case '415':
      return new PersistenceError('file-rejected', 'This file type is not supported.', options);
    default:
      return isUnreachable(error.status ?? 0)
        ? networkError(options)
        : new PersistenceError('unexpected', 'The file could not be transferred.', options);
  }
}

function isUnreachable(status: number): boolean {
  return status === 0 || status === 429 || status >= 500;
}

function networkError(options: ErrorOptions): PersistenceError {
  return new PersistenceError(
    'network',
    'Your account could not be reached. Check your connection and try again.',
    options,
  );
}

function unexpectedError(options: ErrorOptions): PersistenceError {
  return new PersistenceError('unexpected', 'Your account could not process this change.', options);
}
