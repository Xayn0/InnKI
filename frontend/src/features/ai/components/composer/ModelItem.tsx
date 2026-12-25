import { LockKeyhole } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { DropdownMenuRadioItem } from '@/shared/ui';
import type { ModelInfo } from '../../protocol';
import { CompanyIcon } from './CompanyIcon';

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
 * A model in the picker, with a tiny company icon and the provider badge beside its name so it is
 * clear which model and service answer.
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
          'flex w-full items-center gap-1.5',
          isMissing && 'text-fg-muted',
          isDisabled && 'text-fg-subtle',
        )}
      >
        <CompanyIcon modelId={model.id} label={model.label} service={model.service} />
        <span className="truncate">{model.label}</span>
        {model.service && (
          <span className="ml-auto shrink-0 rounded bg-surface-hover px-1.5 py-0.5 text-[11px] font-normal text-fg-muted">
            {model.service}
          </span>
        )}
        {!model.service && isLocked && (
          <LockKeyhole aria-hidden className="ml-auto size-3.5 shrink-0 text-fg-muted" />
        )}
      </span>
      <ModelHint>{describe(model, isLocked)}</ModelHint>
    </DropdownMenuRadioItem>
  );
}

export function ModelHint({ children }: { children: string }) {
  return <span className="block pl-5 text-xs text-fg-muted">{children}</span>;
}

function describe(model: ModelInfo, isLocked: boolean): string {
  const { tier, isFree, available, service, allowance } = model;
  if (isLocked) return 'Needs your own AI account';
  if (!isFree) return TIER_HINTS[tier];
  if (!service) return available ? 'The first one that has room' : 'Not set up yet';
  return (available ? allowance : 'not set up yet') ?? '';
}
