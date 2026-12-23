import { useEffect } from 'react';
import { useAuth } from '@/features/auth';
import { PROVIDER_IDS } from '../lib/providers';
import type { ProviderId } from '../protocol';
import { keyLocation, refreshConnections, useConnectionStore } from '../state/connectionStore';
import { loadModels } from '../state/modelStore';

/** Loads the model list and the connected AI accounts, again whenever the user changes. */
export function useLoadAssistantAccount(): void {
  const { status, user } = useAuth();
  const userId = user?.id;
  useEffect(() => {
    void loadModels();
    if (status === 'loading') return;
    // Without this list everything still works; a stored key is applied by the server.
    refreshConnections().catch(() => undefined);
  }, [status, userId]);
}

export function useConnectedProviders(): ProviderId[] {
  const state = useConnectionStore();
  return PROVIDER_IDS.filter((id) => keyLocation(state, id) !== null);
}
