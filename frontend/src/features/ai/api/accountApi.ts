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

export interface OwnKey {
  provider: ProviderId;
  apiKey: string;

  baseUrl?: string;
}

export function keyHeaders(key: OwnKey | null): Record<string, string> | undefined {
  if (!key) return undefined;
  return {
    [USER_PROVIDER_HEADER]: key.provider,
    [USER_API_KEY_HEADER]: key.apiKey,
    ...(key.baseUrl && { [USER_BASE_URL_HEADER]: key.baseUrl }),
  };
}

export async function fetchModels(): Promise<ModelsResponse> {
  const response = await requestApi('/api/models', { asGuest: true });
  return (await response.json()) as ModelsResponse;
}

export async function fetchOwnModels(
  provider: ProviderId,
  key: OwnKey | null,
  signal?: AbortSignal,
): Promise<OwnModelsResponse['models']> {
  const path = `/api/own-models/${provider}`;
  const response = await requestApi(path, { headers: keyHeaders(key), signal });
  return ((await response.json()) as OwnModelsResponse).models;
}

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
