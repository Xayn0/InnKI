import { useCallback, useSyncExternalStore } from 'react';
import { create } from 'zustand';
import { supabase, useAuth } from '@/features/auth';

export type Loaded<T> =
  { status: 'loading' } | { status: 'failed' } | { status: 'ready'; value: T };

type Client = NonNullable<typeof supabase>;

interface AccountStore<T> {
  useLoaded: () => Loaded<T>;

  set: (userId: string, value: T) => void;
}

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

    const now = useStore.getState();
    if (now.userId === userId && now.state.status === 'loading') useStore.setState({ state });
  };

  return {
    useLoaded: () => {
      const userId = useAuth().user?.id;
      const subscribe = useCallback(
        (onChange: () => void) => {
          const unsubscribe = useStore.subscribe(onChange);
          if (userId) void loadFor(userId);
          return unsubscribe;
        },
        [userId],
      );
      const loaded = useSyncExternalStore(subscribe, useStore.getState, useStore.getState);
      return loaded.userId === userId ? loaded.state : LOADING;
    },
    set: (userId, value) => useStore.setState({ userId, state: { status: 'ready', value } }),
  };
}
