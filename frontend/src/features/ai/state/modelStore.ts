/** The models the server offers. Until they are loaded, or offline, there is just "Auto". */
import { create } from 'zustand';
import { fetchModels } from '../api/accountApi';
import { ownModelProvider } from '../lib/providers';
import type { ModelInfo, ProviderId } from '../protocol';
import { AUTO_MODEL, useSettingsStore } from './settingsStore';

interface ModelState {
  models: ModelInfo[];
}

export const useModelStore = create<ModelState>()(() => ({ models: [] }));

let loading: Promise<void> | null = null;

/** Loads the list once. A failed attempt is repeated on the next call. */
export function loadModels(): Promise<void> {
  loading ??= fetchModels().then(
    ({ models }) => {
      useModelStore.setState({ models });
      leaveMissingModel(models);
    },
    () => {
      loading = null;
    },
  );
  return loading;
}

/**
 * The chosen model is remembered in the browser, but the server may no longer offer it. It does not
 * know the models of the user's own accounts.
 */
function leaveMissingModel(models: readonly ModelInfo[]): void {
  const { model, setModel } = useSettingsStore.getState();
  if (model === AUTO_MODEL || ownModelProvider(model) !== null) return;
  if (!models.some(({ id }) => id === model)) setModel(AUTO_MODEL);
}

/** Whether a model runs for everyone, or with an account the user has connected. */
export function isModelUsable(model: ModelInfo, connected: readonly ProviderId[]): boolean {
  return (
    model.available ||
    connected.includes('openrouter') ||
    (connected.includes('anthropic') && isClaude(model.id))
  );
}

export function isClaude(modelId: string): boolean {
  return modelId.startsWith('claude');
}
