/**
 * Entry point of the persistence layer. See ARCHITECTURE.md §3.5.
 *
 * CONTRACT STUB: replaced by the data-layer owner with IndexedDB (guest) and Supabase (signed-in)
 * repositories, switched automatically on auth changes.
 */
import type { Repositories } from './types';

export type * from './types';

/** stub: the repositories for the current auth state. */
export function getRepositories(): Repositories {
  throw new Error('getRepositories: not implemented yet');
}

/** stub: notified when the active repositories change (sign-in / sign-out). */
export function subscribeToRepositories(_listener: () => void): () => void {
  return () => {};
}

/** stub: React hook returning the active repositories (re-renders on change). */
export function useRepositories(): Repositories {
  return getRepositories();
}
