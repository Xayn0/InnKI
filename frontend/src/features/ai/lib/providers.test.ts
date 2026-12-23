import { describe, expect, it } from 'vitest';
import { ownModelId } from '../protocol';
import { detectProvider, ownModelProvider } from './providers';

describe('detectProvider', () => {
  it.each([
    [`sk-or-v1-${'a1'.repeat(32)}`, 'openrouter'],
    ['sk-ant-api03-abcdefgh', 'anthropic'],
    ['sk-proj-abcdefgh', 'openai'],
    [`AIza${'x'.repeat(35)}`, 'google'],
    ['nvapi-abcdefgh', 'nvidia'],
    ['gsk_abcdefgh', 'groq'],
    [`sk-${'0f'.repeat(16)}`, 'deepseek'],
    ['xai-abcdefgh', 'xai'],
  ])('recognizes %s', (key, provider) => {
    expect(detectProvider(key)).toBe(provider);
  });

  it.each(['', 'sk-or-', 'sk-something', 'a'.repeat(32)])('does not guess for “%s”', (key) => {
    expect(detectProvider(key)).toBeNull();
  });
});

describe('ownModelProvider', () => {
  it('reads the provider, also when the name of the model has colons', () => {
    expect(ownModelProvider(ownModelId('openrouter', 'nvidia/nemotron:free'))).toBe('openrouter');
  });

  it('is null for the models of the server', () => {
    expect(ownModelProvider('auto')).toBeNull();
    expect(ownModelProvider('own:unknown:x')).toBeNull();
  });
});
