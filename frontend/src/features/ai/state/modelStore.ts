/** The models the server offers. Until they are loaded, or offline, there is just "Auto". */
import { create } from 'zustand';
import { fetchModels } from '../api/accountApi';
import type { ModelInfo, ProviderId } from '../protocol';

interface ModelState {
  models: ModelInfo[];
}

export const useModelStore = create<ModelState>()(() => ({ models: [] }));

let loading: Promise<void> | null = null;

/** Loads the list once. A failed attempt is repeated on the next call. */
export function loadModels(): Promise<void> {
  loading ??= fetchModels().then(
    ({ models }) => useModelStore.setState({ models }),
    () => {
      loading = null;
    },
  );
  return loading;
}

/** Whether a model can run with the server's accounts or with the user's own. */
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
