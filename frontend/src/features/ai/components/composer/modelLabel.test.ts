import { describe, expect, it } from 'vitest';
import { ownModelId, type ModelInfo } from '../../protocol';
import { modelLabel } from './modelLabel';

const MODELS: ModelInfo[] = [
  { id: 'claude-opus', label: 'Claude Opus', tier: 'deep', available: true },
  {
    id: 'free-google-gemini-3.5-flash-lite',
    label: 'Gemini 3.5 Flash-Lite',
    tier: 'fast',
    available: true,
    isFree: true,
    service: 'Google',
  },
];

describe('modelLabel', () => {
  it('uses the label of a model that the server offers, with its provider when present', () => {
    expect(modelLabel('claude-opus', MODELS)).toBe('Claude Opus');
    expect(modelLabel('free-google-gemini-3.5-flash-lite', MODELS)).toBe(
      'Gemini 3.5 Flash-Lite · Google',
    );
  });

  it('shortens the name of a model from the user’s own account', () => {
    const id = ownModelId('openrouter', 'nvidia/nemotron-nano:free');
    expect(modelLabel(id, MODELS)).toBe('nemotron-nano:free');
    expect(modelLabel(ownModelId('groq', 'llama-4'), MODELS)).toBe('llama-4');
  });

  it('calls everything else Auto', () => {
    expect(modelLabel('auto', MODELS)).toBe('Auto');
  });
});
