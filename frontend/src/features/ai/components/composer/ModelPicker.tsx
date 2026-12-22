import { ChevronDown } from 'lucide-react';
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
import { openAssistantSettings } from '../../state/settingsDialogStore';
import { AUTO_MODEL, useSettingsStore } from '../../state/settingsStore';

const TIER_HINTS: Record<ModelInfo['tier'], string> = {
  fast: 'Quick lookups',
  balanced: 'Good for most work',
  deep: 'Slow and thorough',
};

/** Chooses the model for the next questions. Unusable ones say what they need. */
export function ModelPicker() {
  const models = useModelStore((state) => state.models);
  const selected = useSettingsStore((state) => state.model);
  const setModel = useSettingsStore((state) => state.setModel);
  const connected = useConnectedProviders();
  const label = models.find((model) => model.id === selected)?.label ?? 'Auto';
  const hasLockedModels = models.some((model) => !isModelUsable(model, connected));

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
        <DropdownMenuRadioGroup value={selected} onValueChange={setModel}>
          <DropdownMenuRadioItem value={AUTO_MODEL}>
            Auto
            <Hint>The best model available</Hint>
          </DropdownMenuRadioItem>
          {models.map((model) => {
            const isUsable = isModelUsable(model, connected);
            return (
              <DropdownMenuRadioItem key={model.id} value={model.id} disabled={!isUsable}>
                {model.label}
                <Hint>{isUsable ? TIER_HINTS[model.tier] : 'Needs your own AI account'}</Hint>
              </DropdownMenuRadioItem>
            );
          })}
        </DropdownMenuRadioGroup>
        {hasLockedModels && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={openAssistantSettings}>
              Connect your account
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
