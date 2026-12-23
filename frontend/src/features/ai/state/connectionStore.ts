/**
 * The user's own AI accounts ("bring your own AI"). There can be one per provider at the same time.
 *
 * A key is never written to browser storage. Signed-in users send it to the server once, which
 * keeps it encrypted. For guests it stays in this store, which is gone when the tab closes.
 */
import { create } from 'zustand';
import { getAccessToken } from '@/features/auth';
import { deleteStoredKey, fetchStoredProviders, storeKey, type OwnKey } from '../api/accountApi';
import { AssistantError } from '../api/AssistantError';
import { ownModelProvider } from '../lib/providers';
import type { ProviderId } from '../protocol';
import { AUTO_MODEL, useSettingsStore } from './settingsStore';

interface ConnectionState {
  /** Providers whose key is stored in the user's InnKI account. */
  stored: ProviderId[];
  /** Keys that are only in this tab's memory. */
  tabKeys: Partial<Record<ProviderId, OwnKey>>;
}

export type KeyLocation = 'account' | 'tab';

export const useConnectionStore = create<ConnectionState>()(() => ({ stored: [], tabKeys: {} }));

/** Updates which keys the account has. Call it when the signed-in user changes. */
export async function refreshConnections(): Promise<void> {
  const isSignedIn = (await getAccessToken()) !== null;
  useConnectionStore.setState({ stored: isSignedIn ? await fetchStoredProviders() : [] });
}

/** Keeps the key in the account if there is one, else in this tab. Returns where it ended up. */
export async function connectKey(key: OwnKey): Promise<KeyLocation> {
  if ((await getAccessToken()) === null) return keepInTab(key);
  try {
    await storeKey(key);
  } catch (error) {
    // This server cannot store keys. The key still works for as long as the tab is open.
    if (!(error instanceof AssistantError) || error.code !== 'service_unavailable') throw error;
    return keepInTab(key);
  }
  useConnectionStore.setState(({ stored, tabKeys }) => ({
    stored: [...new Set([...stored, key.provider])],
    // A key in the tab would take precedence over the one just stored.
    tabKeys: without(tabKeys, key.provider),
  }));
  return 'account';
}

function keepInTab(key: OwnKey): KeyLocation {
  useConnectionStore.setState(({ tabKeys }) => ({ tabKeys: { ...tabKeys, [key.provider]: key } }));
  return 'tab';
}

export async function disconnect(provider: ProviderId): Promise<void> {
  if (useConnectionStore.getState().stored.includes(provider)) await deleteStoredKey(provider);
  useConnectionStore.setState(({ stored, tabKeys }) => ({
    stored: stored.filter((other) => other !== provider),
    tabKeys: without(tabKeys, provider),
  }));
  // Its models cannot answer any more.
  const { model, setModel } = useSettingsStore.getState();
  if (ownModelProvider(model) === provider) setModel(AUTO_MODEL);
}

/** Where the key of a provider is kept, or null when it is not connected. */
export function keyLocation(state: ConnectionState, provider: ProviderId): KeyLocation | null {
  if (state.tabKeys[provider]) return 'tab';
  return state.stored.includes(provider) ? 'account' : null;
}

/**
 * The key from this tab that a question to `model` needs. Our own models run at OpenRouter and at
 * Anthropic. A key that is stored in the account is added by the server.
 */
export function tabKeyFor(model: string): OwnKey | null {
  const { tabKeys } = useConnectionStore.getState();
  const provider = ownModelProvider(model);
  if (provider) return tabKeys[provider] ?? null;
  return tabKeys.openrouter ?? tabKeys.anthropic ?? null;
}

function without(
  tabKeys: ConnectionState['tabKeys'],
  provider: ProviderId,
): ConnectionState['tabKeys'] {
  const { [provider]: _removed, ...rest } = tabKeys;
  return rest;
}
