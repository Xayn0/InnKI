/** Turns Supabase error results into PersistenceErrors. */
import { PersistenceError } from '../errors';

/** The parts of a PostgREST response we look at. Its `status` is 0 when no response arrived. */
interface DatabaseResponse<T> {
  data: T | null;
  error: { code: string; message: string } | null;
  status: number;
}

/** A Storage error. It has no status when no response arrived. */
type AssetFailure = Error & { status?: number; statusCode?: string };

const POSTGRES_FOREIGN_KEY_VIOLATION = '23503';
const POSTGRES_UNIQUE_VIOLATION = '23505';
const POSTGRES_CHECK_VIOLATION = '23514';
const POSTGRES_UNDEFINED_TABLE = '42P01';
const POSTGREST_TABLE_MISSING = 'PGRST205';
/** The limits from supabase/migrations. */
const SIZE_CONSTRAINT = 'documents_content_size';
const ACCOUNT_LIMIT = 'documents_limit';
const HISTORY_LIMITS = [
  'history_limit',
  'trash_limit',
  'document_versions_scene_size',
  'deleted_documents_content_size',
];

export function isUniqueViolation(error: { code?: string } | null): boolean {
  return error?.code === POSTGRES_UNIQUE_VIOLATION;
}

/** Returns the data of a database response, or throws its error as a PersistenceError. */
export function unwrap<T>({ data, error, status }: DatabaseResponse<T>): T {
  if (!error && data !== null) return data;

  const options = { cause: error };
  if (isUnreachable(status)) throw networkError(options);
  if (
    error?.code === POSTGREST_TABLE_MISSING ||
    error?.code === POSTGRES_UNDEFINED_TABLE ||
    status === 404
  ) {
    throw new PersistenceError('unavailable', 'History is not available right now.', options);
  }
  if (error?.code === POSTGRES_FOREIGN_KEY_VIOLATION) {
    throw new PersistenceError('not-found', 'This folder no longer exists.', options);
  }
  if (error?.code === POSTGRES_CHECK_VIOLATION && error.message.includes('moved into itself')) {
    throw new PersistenceError('invalid-move', 'A folder cannot be moved into itself.', options);
  }
  if (error?.code === POSTGRES_CHECK_VIOLATION && error.message.includes(SIZE_CONSTRAINT)) {
    throw new PersistenceError(
      'unexpected',
      'This document is too large for your account. Continue in a new draft, or delete parts of it.',
      options,
    );
  }
  if (error?.code === POSTGRES_CHECK_VIOLATION && error.message.includes(ACCOUNT_LIMIT)) {
    throw new PersistenceError(
      'unexpected',
      'Your account has no room for more drafts. Delete some that you no longer need, then try again.',
      options,
    );
  }
  if (
    error?.code === POSTGRES_CHECK_VIOLATION &&
    HISTORY_LIMITS.some((limit) => error.message.includes(limit))
  ) {
    throw new PersistenceError(
      'unavailable',
      'There is not enough room to store more history.',
      options,
    );
  }
  if (status === 401) {
    throw new PersistenceError('unexpected', 'Your session has expired. Sign in again.', options);
  }
  throw new PersistenceError('unexpected', 'Your account could not process this change.', options);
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
