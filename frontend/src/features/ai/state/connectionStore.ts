/**
 * The user's own AI accounts ("bring your own AI").
 *
 * A key is never written to browser storage. Signed-in users send it to the server once, which
 * keeps it encrypted. For guests it stays in this store, which is gone when the tab closes.
 */
import { create } from 'zustand';
import { getAccessToken } from '@/features/auth';
import { deleteStoredKey, fetchStoredProviders, storeKey } from '../api/accountApi';
import { AssistantError } from '../api/AssistantError';
import type { OwnKey } from '../api/streamAgentRun';
import type { ProviderId } from '../protocol';

interface ConnectionState {
  /** Providers whose key is stored in the user's InnKI account. */
  stored: ProviderId[];
  /** A key that is only in this tab's memory. */
  tabKey: OwnKey | null;
}

export type KeyLocation = 'account' | 'tab';

export const useConnectionStore = create<ConnectionState>()(() => ({ stored: [], tabKey: null }));

/** Updates which keys the account has. Call it when the signed-in user changes. */
export async function refreshConnections(): Promise<void> {
  const isSignedIn = (await getAccessToken()) !== null;
  useConnectionStore.setState({ stored: isSignedIn ? await fetchStoredProviders() : [] });
}

/** Keeps the key in the account if there is one, else in this tab. Returns where it ended up. */
export async function connectKey({ provider, apiKey }: OwnKey): Promise<KeyLocation> {
  if ((await getAccessToken()) === null) {
    useConnectionStore.setState({ tabKey: { provider, apiKey } });
    return 'tab';
  }
  try {
    await storeKey(provider, apiKey);
  } catch (error) {
    // This server cannot store keys. The key still works for as long as the tab is open.
    if (!(error instanceof AssistantError) || error.code !== 'service_unavailable') throw error;
    useConnectionStore.setState({ tabKey: { provider, apiKey } });
    return 'tab';
  }
  useConnectionStore.setState(({ stored, tabKey }) => ({
    stored: [...new Set([...stored, provider])],
    // A key in the tab would take precedence over the one just stored.
    tabKey: tabKey?.provider === provider ? null : tabKey,
  }));
  return 'account';
}

export async function disconnect(provider: ProviderId): Promise<void> {
  if (useConnectionStore.getState().stored.includes(provider)) await deleteStoredKey(provider);
  useConnectionStore.setState(({ stored, tabKey }) => ({
    stored: stored.filter((other) => other !== provider),
    tabKey: tabKey?.provider === provider ? null : tabKey,
  }));
}

/** Where the key of a provider is kept, or null when it is not connected. */
export function keyLocation(state: ConnectionState, provider: ProviderId): KeyLocation | null {
  if (state.tabKey?.provider === provider) return 'tab';
  return state.stored.includes(provider) ? 'account' : null;
}
