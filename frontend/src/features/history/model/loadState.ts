import { PersistenceError } from '@/services/persistence';

export type LoadState<T> =
  { status: 'loading' } | { status: 'failed'; message: string } | { status: 'ready'; value: T };

export const LOADING = { status: 'loading' } as const;

export async function load<T>(request: () => Promise<T>): Promise<LoadState<T>> {
  try {
    return { status: 'ready', value: await request() };
  } catch (error) {
    return { status: 'failed', message: historyErrorMessage(error) };
  }
}

export function historyErrorMessage(error: unknown): string {
  return error instanceof PersistenceError ? error.message : 'Something went wrong. Try again.';
}
