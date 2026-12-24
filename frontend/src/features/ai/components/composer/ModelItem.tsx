import { LockKeyhole } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { DropdownMenuRadioItem } from '@/shared/ui';
import type { ModelInfo } from '../../protocol';

const TIER_HINTS: Record<ModelInfo['tier'], string> = {
  fast: 'Quick lookups',
  balanced: 'Good for most work',
  deep: 'Slow and thorough',
};

interface ModelItemProps {
  model: ModelInfo;
  /** It takes an AI account of the user's own, which is not connected. */
  isLocked: boolean;
  isDisabled: boolean;
}

/**
 * A model in the picker. A free one that is not set up yet can be chosen all the same: the answer then
 * says what is missing, and it works as soon as the server has its key.
 */
export function ModelItem({ model, isLocked, isDisabled }: ModelItemProps) {
  const isMissing = model.isFree && !model.available;
  return (
    <DropdownMenuRadioItem
      value={model.id}
      disabled={isDisabled}
      // Only the name is faded. The reason below it has to be readable.
      className="data-disabled:opacity-100"
    >
      <span
        className={cn(
          'flex items-center gap-1.5',
          isMissing && 'text-fg-muted',
          isDisabled && 'text-fg-subtle',
        )}
      >
        {model.label}
        {isLocked && <LockKeyhole aria-hidden className="size-3.5 text-fg-muted" />}
      </span>
      <ModelHint>{describe(model, isLocked)}</ModelHint>
    </DropdownMenuRadioItem>
  );
}

export function ModelHint({ children }: { children: string }) {
  return <span className="block text-xs text-fg-muted">{children}</span>;
}

function describe(model: ModelInfo, isLocked: boolean): string {
  const { tier, isFree, available, service, allowance } = model;
  if (isLocked) return 'Needs your own AI account';
  if (!isFree) return TIER_HINTS[tier];
  if (!service) return available ? 'The first one that has room' : 'Not set up yet';
  return [service, available ? allowance : 'not set up yet'].filter(Boolean).join(', ');
}
