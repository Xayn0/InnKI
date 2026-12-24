/** What the server offers. Until that is loaded, or offline, there is just "Auto". */
import { create } from 'zustand';
import { fetchModels } from '../api/accountApi';
import { ownModelProvider } from '../lib/providers';
import type { ModelInfo, ProviderId } from '../protocol';
import { AUTO_MODEL, useSettingsStore } from './settingsStore';

interface ModelState {
  models: ModelInfo[];
  /** What the server understands. Three is the last version that did not say. */
  protocolVersion: number;
}

export const useModelStore = create<ModelState>()(() => ({
  models: [],
  protocolVersion: 3,
}));

let loading: Promise<void> | null = null;

/** Loads the list once. A failed attempt is repeated on the next call. */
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

/** Loads the list again. If that fails, the one from before stays. */
export function refreshModels(): Promise<void> {
  loading = null;
  return loadModels();
}

/** A question does not wait longer than this to learn what the server understands. */
const MAX_WAIT_MS = 1000;

/** The version of the protocol that the server understands, or the oldest one while it is unknown. */
export async function serverVersion(): Promise<number> {
  await Promise.race([loadModels(), new Promise((resolve) => setTimeout(resolve, MAX_WAIT_MS))]);
  return useModelStore.getState().protocolVersion;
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

/** Whether a model runs with an AI account of the user's own only, and there is none for it. */
export function needsOwnAccount(model: ModelInfo, connected: readonly ProviderId[]): boolean {
  if (model.available || model.isFree || connected.includes('openrouter')) return false;
  return !(connected.includes('anthropic') && isClaude(model.id));
}

export function isClaude(modelId: string): boolean {
  return modelId.startsWith('claude');
}
