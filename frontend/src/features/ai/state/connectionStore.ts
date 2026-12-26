import { create } from 'zustand';
import { getAccessToken } from '@/features/auth';
import { deleteStoredKey, fetchStoredProviders, storeKey, type OwnKey } from '../api/accountApi';
import { AssistantError } from '../api/AssistantError';
import { ownModelProvider } from '../lib/providers';
import type { ProviderId } from '../protocol';
import { AUTO_MODEL, useSettingsStore } from './settingsStore';

interface ConnectionState {
  stored: ProviderId[];

  tabKeys: Partial<Record<ProviderId, OwnKey>>;
}

export type KeyLocation = 'account' | 'tab';

export const useConnectionStore = create<ConnectionState>()(() => ({ stored: [], tabKeys: {} }));

export async function refreshConnections(): Promise<void> {
  const isSignedIn = (await getAccessToken()) !== null;
  useConnectionStore.setState({ stored: isSignedIn ? await fetchStoredProviders() : [] });
}

export async function connectKey(key: OwnKey): Promise<KeyLocation> {
  if ((await getAccessToken()) === null) return keepInTab(key);
  try {
    await storeKey(key);
  } catch (error) {
    if (!(error instanceof AssistantError) || error.code !== 'service_unavailable') throw error;
    return keepInTab(key);
  }
  useConnectionStore.setState(({ stored, tabKeys }) => ({
    stored: [...new Set([...stored, key.provider])],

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

  const { model, setModel } = useSettingsStore.getState();
  if (ownModelProvider(model) === provider) setModel(AUTO_MODEL);
}

export function keyLocation(state: ConnectionState, provider: ProviderId): KeyLocation | null {
  if (state.tabKeys[provider]) return 'tab';
  return state.stored.includes(provider) ? 'account' : null;
}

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
