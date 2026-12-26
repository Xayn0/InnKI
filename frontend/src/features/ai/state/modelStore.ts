import { create } from 'zustand';
import { fetchModels } from '../api/accountApi';
import { ownModelProvider } from '../lib/providers';
import type { ModelInfo, ProviderId } from '../protocol';
import { AUTO_MODEL, useSettingsStore } from './settingsStore';

interface ModelState {
  models: ModelInfo[];

  protocolVersion: number;
}

export const useModelStore = create<ModelState>()(() => ({
  models: [],
  protocolVersion: 3,
}));

let loading: Promise<void> | null = null;

export function loadModels(): Promise<void> {
  loading ??= fetchModels().then(
    ({ models, protocolVersion = 3 }) => {
      useModelStore.setState({ models, protocolVersion });
      leaveMissingModel(models);
    },
    () => {
      loading = null;
    },
  );
  return loading;
}

export function refreshModels(): Promise<void> {
  loading = null;
  return loadModels();
}

const MAX_WAIT_MS = 1000;

export async function serverVersion(): Promise<number> {
  await Promise.race([loadModels(), new Promise((resolve) => setTimeout(resolve, MAX_WAIT_MS))]);
  return useModelStore.getState().protocolVersion;
}

function leaveMissingModel(models: readonly ModelInfo[]): void {
  const { model, setModel } = useSettingsStore.getState();
  if (model === AUTO_MODEL || ownModelProvider(model) !== null) return;
  if (!models.some(({ id }) => id === model)) setModel(AUTO_MODEL);
}

export function needsOwnAccount(model: ModelInfo, connected: readonly ProviderId[]): boolean {
  if (model.available || model.isFree || connected.includes('openrouter')) return false;
  return !(connected.includes('anthropic') && isClaude(model.id));
}

export function isClaude(modelId: string): boolean {
  return modelId.startsWith('claude');
}
