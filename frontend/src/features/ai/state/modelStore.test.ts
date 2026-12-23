import { afterEach, expect, it, vi } from 'vitest';
import type { ModelsResponse } from '../protocol';
import { loadModels } from './modelStore';
import { AUTO_MODEL, useSettingsStore } from './settingsStore';

vi.mock('../api/accountApi', () => ({
  fetchModels: async (): Promise<ModelsResponse> => ({
    defaultModel: 'auto',
    models: [
      {
        id: 'claude-fable-5-2',
        label: 'Claude Fable 5.2',
        provider: 'anthropic',
        tier: 'fast',
        vision: true,
        available: true,
      },
    ],
  }),
}));

afterEach(() => {
  useSettingsStore.setState({ model: AUTO_MODEL });
  vi.resetModules();
});

it('goes back to Auto when the server no longer offers the chosen model', async () => {
  useSettingsStore.setState({ model: 'claude-fable-5-1' });
  await loadModels();
  expect(useSettingsStore.getState().model).toBe(AUTO_MODEL);
});
