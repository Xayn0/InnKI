/** The AI services that a user can connect an account of, and how to recognize their keys. Pure. */
import type { ProviderId } from '../protocol';

export interface Provider {
  name: string;
  /** The page where a signed-in user creates a key. The user's own service has none we know of. */
  keyUrl?: string;
  /** Matches the keys of this provider and of no other. Some providers have no such mark. */
  keyPattern?: RegExp;
}

/** The first one is suggested to everyone: a single account there reaches almost any model. */
export const PROVIDERS: Record<ProviderId, Provider> = {
  openrouter: {
    name: 'OpenRouter',
    keyUrl: 'https://openrouter.ai/settings/keys',
    keyPattern: /^sk-or-\S{8,}$/,
  },
  anthropic: {
    name: 'Anthropic',
    keyUrl: 'https://platform.claude.com/settings/keys',
    keyPattern: /^sk-ant-\S{8,}$/,
  },
  openai: {
    name: 'OpenAI',
    keyUrl: 'https://platform.openai.com/api-keys',
    keyPattern: /^sk-(proj|svcacct|admin)-\S{8,}$/,
  },
  google: {
    name: 'Google Gemini',
    keyUrl: 'https://aistudio.google.com/apikey',
    keyPattern: /^AIza\S{20,}$/,
  },
  nvidia: {
    name: 'NVIDIA',
    keyUrl: 'https://build.nvidia.com/settings/api-keys',
    keyPattern: /^nvapi-\S{8,}$/,
  },
  groq: {
    name: 'Groq',
    keyUrl: 'https://console.groq.com/keys',
    keyPattern: /^gsk_\S{8,}$/,
  },
  mistral: { name: 'Mistral', keyUrl: 'https://console.mistral.ai/api-keys' },
  deepseek: {
    name: 'DeepSeek',
    keyUrl: 'https://platform.deepseek.com/api_keys',
    keyPattern: /^sk-[0-9a-f]{32}$/,
  },
  xai: { name: 'xAI', keyUrl: 'https://console.x.ai', keyPattern: /^xai-\S{8,}$/ },
  custom: { name: 'Another service' },
};

export const PROVIDER_IDS = Object.keys(PROVIDERS) as ProviderId[];

/** Which provider a pasted key belongs to, or null when the key does not tell. */
export function detectProvider(apiKey: string): ProviderId | null {
  return PROVIDER_IDS.find((id) => PROVIDERS[id].keyPattern?.test(apiKey)) ?? null;
}

/** The provider of a model of the user's own account, see `ownModelId`. Null for all others. */
export function ownModelProvider(modelId: string): ProviderId | null {
  const [prefix, provider] = modelId.split(':');
  return prefix === 'own' ? (PROVIDER_IDS.find((id) => id === provider) ?? null) : null;
}
