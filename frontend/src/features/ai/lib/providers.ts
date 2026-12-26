import type { ProviderId } from '../protocol';

export interface Provider {
  name: string;

  keyUrl?: string;

  keyPattern?: RegExp;
}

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

export function detectProvider(apiKey: string): ProviderId | null {
  return PROVIDER_IDS.find((id) => PROVIDERS[id].keyPattern?.test(apiKey)) ?? null;
}

export function ownModelProvider(modelId: string): ProviderId | null {
  const [prefix, provider] = modelId.split(':');
  return prefix === 'own' ? (PROVIDER_IDS.find((id) => id === provider) ?? null) : null;
}
