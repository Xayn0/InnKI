import { useEffect, useState } from 'react';
import { fetchOwnModels } from '../api/accountApi';
import { toFailure } from '../api/AssistantError';
import type { OwnModelsResponse, ProviderId } from '../protocol';
import { useConnectionStore } from '../state/connectionStore';

export type OwnModelList =
  | { status: 'loading' }
  | { status: 'failed'; message: string }
  | { status: 'ready'; models: OwnModelsResponse['models'] };

/** What the user's account at a provider offers. Asked for again when the key changes. */
export function useOwnModels(provider: ProviderId): OwnModelList {
  const key = useConnectionStore(({ tabKeys }) => tabKeys[provider] ?? null);
  const [list, setList] = useState<OwnModelList>({ status: 'loading' });

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    fetchOwnModels(provider, key, signal).then(
      (models) => {
        if (!signal.aborted) setList({ status: 'ready', models });
      },
      (error: unknown) => {
        if (!signal.aborted) setList({ status: 'failed', message: toFailure(error).message });
      },
    );
    return () => controller.abort();
  }, [provider, key]);

  return list;
}
