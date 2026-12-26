import { LockKeyhole } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { DropdownMenuRadioItem } from '@/shared/ui';
import type { ModelInfo } from '../../protocol';
import { CompanyIcon } from './CompanyIcon';
import { formatUsd } from './modelLabel';

const TIER_HINTS: Record<ModelInfo['tier'], string> = {
  fast: 'Quick lookups',
  balanced: 'Good for most work',
  deep: 'Slow and thorough',
};

function formatModelPrice(priceIn: number, priceOut: number): string {
  return `${formatUsd(priceIn)} / ${formatUsd(priceOut)}`;
}

interface ModelItemProps {
  model: ModelInfo;
  isLocked: boolean;
  isDisabled: boolean;
}

export function ModelItem({ model, isLocked, isDisabled }: ModelItemProps) {
  const isMissing = model.isFree && !model.available;
  const hasPrice = !model.isFree && model.priceIn !== undefined && model.priceOut !== undefined;
  return (
    <DropdownMenuRadioItem
      value={model.id}
      disabled={isDisabled}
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
        {model.isFree ? (
          <span className="ml-auto shrink-0 rounded bg-accent-soft px-1.5 py-0.5 text-[11px] font-normal text-accent">
            Free
          </span>
        ) : hasPrice ? (
          <span
            title="Per 1M tokens (input / output)"
            className="ml-auto shrink-0 rounded bg-surface-hover px-1.5 py-0.5 text-[11px] font-normal text-fg-muted tabular-nums"
          >
            {formatModelPrice(model.priceIn!, model.priceOut!)}
          </span>
        ) : isLocked ? (
          <LockKeyhole aria-hidden className="ml-auto size-3.5 shrink-0 text-fg-muted" />
        ) : null}
      </span>
      <ModelHint>{describe(model, isLocked, hasPrice)}</ModelHint>
    </DropdownMenuRadioItem>
  );
}

export function ModelHint({ children }: { children: string }) {
  return <span className="block pl-5 text-xs text-fg-muted">{children}</span>;
}

function describe(model: ModelInfo, isLocked: boolean, hasPrice: boolean): string {
  const { tier, isFree, available, service, allowance } = model;
  if (isLocked) return 'Needs your own AI account';
  if (!isFree) return hasPrice ? `${TIER_HINTS[tier]} · per 1M tokens` : TIER_HINTS[tier];
  if (!service) return available ? 'The first one that has room' : 'Not set up yet';
  return (available ? allowance : 'not set up yet') ?? '';
}
