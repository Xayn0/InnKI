import type { ModelInfo } from '../../protocol';

/** A model of the user's own account: `own:<provider>:<the provider's name for it>`. */
const OWN_MODEL = /^own:[^:]+:(.+)$/;

/** How a chosen model is called: by the server's label, or for one of the user's own by its name. */
export function modelLabel(id: string, models: readonly ModelInfo[]): string {
  return models.find((model) => model.id === id)?.label ?? ownModelName(id) ?? 'Auto';
}

/** "own:openrouter:nvidia/nemotron-nano:free" is just "nemotron-nano:free". Null for other ids. */
export function ownModelName(id: string): string | null {
  const name = OWN_MODEL.exec(id)?.[1];
  return name?.split('/').at(-1) ?? null;
}
