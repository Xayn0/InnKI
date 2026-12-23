import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { Button, toast } from '@/shared/ui';
import { toFailure } from '../../api/AssistantError';
import { ownModelProvider, PROVIDERS } from '../../lib/providers';
import { ownModelId, type ProviderId } from '../../protocol';
import { disconnect, keyLocation, useConnectionStore } from '../../state/connectionStore';
import { useSettingsStore } from '../../state/settingsStore';
import { ModelChooser } from './ModelChooser';

interface ConnectedAccountProps {
  provider: ProviderId;
  /** The list of its models is open. */
  isChoosing: boolean;
  onChoosingChange: (isChoosing: boolean) => void;
}

/** One of the user's AI accounts, with the model of it that is in use. */
export function ConnectedAccount({
  provider,
  isChoosing,
  onChoosingChange,
}: ConnectedAccountProps) {
  const location = useConnectionStore((state) => keyLocation(state, provider));
  const address = useConnectionStore((state) => state.tabKeys[provider]?.baseUrl);
  const model = useSettingsStore((state) => state.model);
  const [isBusy, setIsBusy] = useState(false);
  const { name } = PROVIDERS[provider];
  const usedModel =
    ownModelProvider(model) === provider ? model.slice(ownModelId(provider, '').length) : null;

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
    <li className="rounded-lg border border-border py-1.5 pr-1.5 pl-3">
      <div className="flex items-center gap-1">
        <div className="mr-auto min-w-0">
          <p className="truncate">
            {address ? new URL(address).host : name}
            {location === 'tab' && <span className="text-fg-muted">, in this tab only</span>}
          </p>
          {usedModel && <p className="truncate text-xs text-fg-muted">Using {usedModel}</p>}
        </div>
        <Button
          size="sm"
          variant="ghost"
          aria-expanded={isChoosing}
          onClick={() => onChoosingChange(!isChoosing)}
        >
          Choose a model
          <ChevronDown aria-hidden className={cn(isChoosing && 'rotate-180')} />
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className="text-fg-muted"
          loading={isBusy}
          onClick={() => void remove()}
        >
          Disconnect
        </Button>
      </div>
      {isChoosing && (
        <div className="pr-1.5 pb-1.5">
          <ModelChooser provider={provider} onChosen={() => onChoosingChange(false)} />
          <p className="mt-1.5 text-xs text-pretty text-fg-muted">
            Choose one that can see images. Without that, it cannot read your handwriting.
          </p>
        </div>
      )}
    </li>
  );
}
