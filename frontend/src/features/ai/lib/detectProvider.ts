import type { ProviderId } from '../protocol';

/** Which provider a pasted key belongs to, or null when it is not a key we can use. */
export function detectProvider(apiKey: string): ProviderId | null {
  if (/^sk-or-\S{8,}$/.test(apiKey)) return 'openrouter';
  if (/^sk-ant-\S{8,}$/.test(apiKey)) return 'anthropic';
  return null;
}
