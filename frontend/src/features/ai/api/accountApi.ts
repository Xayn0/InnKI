/** The model list, and the user's own AI accounts: their keys, and what they offer. */
import {
  USER_API_KEY_HEADER,
  USER_BASE_URL_HEADER,
  USER_PROVIDER_HEADER,
  type CredentialsResponse,
  type ModelsResponse,
  type OwnModelsResponse,
  type ProviderId,
  type SaveCredentialRequest,
} from '../protocol';
import { requestApi } from './requestApi';

/** The key to an AI account of the user. */
export interface OwnKey {
  provider: ProviderId;
  apiKey: string;
  /** Only for `custom`: where that service is. */
  baseUrl?: string;
}

/** For requests that need a key which is only in this tab. */
export function keyHeaders(key: OwnKey | null): Record<string, string> | undefined {
  if (!key) return undefined;
  return {
    [USER_PROVIDER_HEADER]: key.provider,
    [USER_API_KEY_HEADER]: key.apiKey,
    ...(key.baseUrl && { [USER_BASE_URL_HEADER]: key.baseUrl }),
  };
}

/**
 * The same for everyone: `available` then stands for "without an AI account of your own", and does not
 * get out of date when the user signs in or disconnects one.
 */
export async function fetchModels(): Promise<ModelsResponse> {
  const response = await requestApi('/api/models', { asGuest: true });
  return (await response.json()) as ModelsResponse;
}

/** The models of an account of the user. `key` is null when the server has it. */
export async function fetchOwnModels(
  provider: ProviderId,
  key: OwnKey | null,
  signal?: AbortSignal,
): Promise<OwnModelsResponse['models']> {
  const path = `/api/own-models/${provider}`;
  const response = await requestApi(path, { headers: keyHeaders(key), signal });
  return ((await response.json()) as OwnModelsResponse).models;
}

/** Which providers have a stored key. The keys themselves never come back. */
export async function fetchStoredProviders(): Promise<ProviderId[]> {
  const response = await requestApi('/api/credentials');
  const { credentials } = (await response.json()) as CredentialsResponse;
  return credentials.filter((entry) => entry.connected).map((entry) => entry.provider);
}

export async function storeKey({ provider, apiKey, baseUrl }: OwnKey): Promise<void> {
  const body: SaveCredentialRequest = { apiKey, baseUrl };
  await requestApi(`/api/credentials/${provider}`, { method: 'PUT', body });
}

export async function deleteStoredKey(provider: ProviderId): Promise<void> {
  await requestApi(`/api/credentials/${provider}`, { method: 'DELETE' });
}
