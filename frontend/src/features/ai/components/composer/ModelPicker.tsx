import { ChevronDown, LockKeyhole } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/shared/ui';
import { useConnectedProviders } from '../../hooks/useAssistantAccount';
import type { ModelInfo } from '../../protocol';
import { isModelUsable, useModelStore } from '../../state/modelStore';
import { AUTO_MODEL, useSettingsStore } from '../../state/settingsStore';
import { modelLabel, ownModelName } from './modelLabel';

const TIER_HINTS: Record<ModelInfo['tier'], string> = {
  fast: 'Quick lookups',
  balanced: 'Good for most work',
  deep: 'Slow and thorough',
};

interface ModelPickerProps {
  /** Shows where to connect AI accounts and use their models. Leave it out where that is on screen. */
  onConnect?: () => void;
}

/** Chooses the model for the next questions. Those that need the user's own account say so. */
export function ModelPicker({ onConnect }: ModelPickerProps) {
  const models = useModelStore((state) => state.models);
  const selected = useSettingsStore((state) => state.model);
  const setModel = useSettingsStore((state) => state.setModel);
  const connected = useConnectedProviders();
  const label = modelLabel(selected, models);
  const ownModel = ownModelName(selected);
  const lockedIds = models.filter((model) => !isModelUsable(model, connected)).map(({ id }) => id);

  const choose = (id: string) => {
    if (lockedIds.includes(id)) onConnect?.();
    else setModel(id);
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          size="sm"
          variant="ghost"
          aria-label={`Model: ${label}`}
          className="min-w-0 shrink font-normal text-fg-muted pointer-coarse:px-2"
        >
          <span className="truncate">{label}</span>
          <ChevronDown aria-hidden className="size-3.5! shrink-0" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-64">
        <DropdownMenuRadioGroup value={selected} onValueChange={choose}>
          <DropdownMenuRadioItem value={AUTO_MODEL}>
            Auto
            <Hint>The best model available</Hint>
          </DropdownMenuRadioItem>
          {ownModel && (
            <DropdownMenuRadioItem value={selected}>
              <span className="wrap-anywhere">{ownModel}</span>
              <Hint>From your own account</Hint>
            </DropdownMenuRadioItem>
          )}
          {models.map((model) => {
            const isLocked = lockedIds.includes(model.id);
            const isDisabled = isLocked && !onConnect;
            return (
              <DropdownMenuRadioItem
                key={model.id}
                value={model.id}
                disabled={isDisabled}
                // Only the name is faded. The reason below it has to be readable.
                className="data-disabled:opacity-100"
              >
                <span className={cn('flex items-center gap-1.5', isDisabled && 'text-fg-subtle')}>
                  {model.label}
                  {isLocked && <LockKeyhole aria-hidden className="size-3.5 text-fg-muted" />}
                </span>
                <Hint>{isLocked ? 'Needs your own AI account' : TIER_HINTS[model.tier]}</Hint>
              </DropdownMenuRadioItem>
            );
          })}
        </DropdownMenuRadioGroup>
        {onConnect && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={onConnect}>
              {connected.length > 0 ? 'Use another model' : 'Connect your account'}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Hint({ children }: { children: string }) {
  return <span className="block text-xs text-fg-muted">{children}</span>;
}
