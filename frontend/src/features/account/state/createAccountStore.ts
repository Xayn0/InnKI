/**
 * Something about the signed-in user that is loaded from Supabase once, however many components ask for
 * it (Factory). Row-level security limits every answer to rows of their own.
 */
import { useEffect } from 'react';
import { create } from 'zustand';
import { supabase, useAuth } from '@/features/auth';

export type Loaded<T> =
  | { status: 'loading' }
  /** The next component that asks tries again. */
  | { status: 'failed' }
  | { status: 'ready'; value: T };

type Client = NonNullable<typeof supabase>;

interface AccountStore<T> {
  /** For guests, it stays at `loading`. */
  useLoaded: () => Loaded<T>;
  /** Takes over what was just saved. */
  set: (userId: string, value: T) => void;
}

/** `load` may reject. */
export function createAccountStore<T>(
  load: (client: Client, userId: string) => Promise<T>,
): AccountStore<T> {
  const LOADING: Loaded<T> = { status: 'loading' };
  const useStore = create<{ userId: string | null; state: Loaded<T> }>()(() => ({
    userId: null,
    state: LOADING,
  }));

  const loadFor = async (userId: string) => {
    const current = useStore.getState();
    if (!supabase || (current.userId === userId && current.state.status !== 'failed')) return;
    useStore.setState({ userId, state: LOADING });
    const state = await load(supabase, userId).then(
      (value): Loaded<T> => ({ status: 'ready', value }),
      (): Loaded<T> => ({ status: 'failed' }),
    );
    // Someone else may have signed in meanwhile, or the user has saved something newer.
    const now = useStore.getState();
    if (now.userId === userId && now.state.status === 'loading') useStore.setState({ state });
  };

  return {
    useLoaded: () => {
      const userId = useAuth().user?.id;
      const loaded = useStore();
      useEffect(() => {
        if (userId) void loadFor(userId);
      }, [userId]);
      return loaded.userId === userId ? loaded.state : LOADING;
    },
    set: (userId, value) => useStore.setState({ userId, state: { status: 'ready', value } }),
  };
}
