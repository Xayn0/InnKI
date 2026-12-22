import { useState } from 'react';
import { CircleCheck } from 'lucide-react';
import { Button, toast } from '@/shared/ui';
import { toFailure } from '../../api/AssistantError';
import type { ProviderId } from '../../protocol';
import { disconnect, keyLocation, useConnectionStore } from '../../state/connectionStore';
import { PROVIDER_NAMES } from './providerNames';

export function ConnectedAccount({ provider }: { provider: ProviderId }) {
  const location = useConnectionStore((state) => keyLocation(state, provider));
  const [isBusy, setIsBusy] = useState(false);
  const name = PROVIDER_NAMES[provider];

  const remove = async () => {
    setIsBusy(true);
    try {
      await disconnect(provider);
    } catch (error) {
      toast.error(`Could not disconnect ${name}`, { description: toFailure(error).message });
      setIsBusy(false);
    }
  };

  return (
    <li className="flex items-center gap-2 rounded-lg border border-border py-1.5 pr-1.5 pl-3">
      <CircleCheck aria-hidden className="size-4 shrink-0 text-success" />
      <span className="mr-auto">
        {name} is connected
        {location === 'tab' && <span className="text-fg-muted"> in this tab</span>}
      </span>
      <Button size="sm" variant="ghost" loading={isBusy} onClick={() => void remove()}>
        Disconnect
      </Button>
    </li>
  );
}
