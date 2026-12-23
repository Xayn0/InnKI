/** The model list, and the AI keys a signed-in user stores on the server. */
import type {
  CredentialsResponse,
  ModelsResponse,
  ProviderId,
  SaveCredentialRequest,
} from '../protocol';
import { requestApi } from './requestApi';

/**
 * The same for everyone: `available` then stands for "without an AI account of your own", and does not
 * get out of date when the user signs in or disconnects one.
 */
export async function fetchModels(): Promise<ModelsResponse> {
  const response = await requestApi('/api/models', { asGuest: true });
  return (await response.json()) as ModelsResponse;
}

/** Which providers have a stored key. The keys themselves never come back. */
export async function fetchStoredProviders(): Promise<ProviderId[]> {
  const response = await requestApi('/api/credentials');
  const { credentials } = (await response.json()) as CredentialsResponse;
  return credentials.filter((entry) => entry.connected).map((entry) => entry.provider);
}

export async function storeKey(provider: ProviderId, apiKey: string): Promise<void> {
  const body: SaveCredentialRequest = { apiKey };
  await requestApi(`/api/credentials/${provider}`, { method: 'PUT', body });
}

export async function deleteStoredKey(provider: ProviderId): Promise<void> {
  await requestApi(`/api/credentials/${provider}`, { method: 'DELETE' });
}
