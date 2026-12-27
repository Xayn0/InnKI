import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { useRef, useState } from 'react';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/shared/ui';
import { useConnectedProviders } from '../../hooks/assistantHooks';
import type { ModelInfo, ProviderId } from '../../protocol';
import { isClaude, needsOwnAccount, refreshModels, useModelStore } from '../../state/modelStore';
import { AUTO_MODEL, useSettingsStore } from '../../state/settingsStore';
import { CompanyIcon } from './CompanyIcon';
import { ModelHint, ModelItem } from './ModelItem';
import { formatUsd, modelLabel, ownModelName } from './modelLabel';

const PROVIDER_ORDER = ['OpenRouter', 'Anthropic', 'Google', 'Cloudflare', 'Requesty', 'Z.ai'];

interface ProviderGroup {
  name: string;
  models: ModelInfo[];
}

export interface ModelPickerProps {
  value?: string;
  onValueChange?: (modelId: string) => void;
  onConnect?: () => void;
}

export function ModelPicker({ value, onValueChange, onConnect }: ModelPickerProps) {
  const models = useModelStore((state) => state.models);
  const storedModel = useSettingsStore((state) => state.model);
  const setStoredModel = useSettingsStore((state) => state.setModel);
  const selected = value ?? storedModel;
  const setModel = onValueChange ?? setStoredModel;
  const connected = useConnectedProviders();
  const [activeProvider, setActiveProvider] = useState<string | null>(null);
  const menu = useRef<HTMLDivElement>(null);

  const label = modelLabel(selected, models);
  const ownModel = ownModelName(selected);
  const current = models.find((model) => model.id === selected);
  const freePool = models.find((model) => model.id === 'free');
  const isLocked = (model: ModelInfo) => needsOwnAccount(model, connected);
  const selectable = models.filter(
    (model) =>
      model.id !== 'free' &&
      (model.isFree
        ? model.available || model.id === selected
        : !isLocked(model) || model.id === selected),
  );
  const groups = groupByProvider(selectable, connected);
  const activeGroup = activeProvider
    ? (groups.find((group) => group.name === activeProvider) ?? null)
    : null;

  const onOpenChange = (isOpen: boolean) => {
    if (!isOpen) {
      setActiveProvider(null);
      return;
    }
    void refreshModels();
    requestAnimationFrame(() => {
      menu.current?.querySelector('[aria-checked="true"]')?.scrollIntoView({ block: 'center' });
    });
  };

  const choose = (id: string) => {
    const model = models.find((candidate) => candidate.id === id);
    if (model && isLocked(model)) onConnect?.();
    else setModel(id);
  };

  const showFreePool =
    freePool !== undefined && (selected === 'free' || (groups.length === 0 && freePool.available));

  return (
    <DropdownMenu onOpenChange={onOpenChange}>
      <DropdownMenuTrigger asChild>
        <Button
          size="sm"
          variant="ghost"
          aria-label={`Model: ${label}`}
          className="min-w-0 shrink overflow-hidden font-normal text-fg-muted pointer-coarse:px-2"
        >
          <CompanyIcon
            modelId={selected}
            label={current?.label ?? ownModel ?? 'Auto'}
            service={current?.service}
          />
          <span className="min-w-0 max-w-full truncate">{label}</span>
          <ChevronDown aria-hidden className="size-3.5! shrink-0" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        ref={menu}
        className="max-h-[min(30rem,var(--radix-dropdown-menu-content-available-height))] w-80"
      >
        {activeGroup ? (
          <>
            <DropdownMenuItem
              onSelect={(event) => {
                event.preventDefault();
                setActiveProvider(null);
              }}
              className="gap-1.5 font-medium"
            >
              <ChevronLeft aria-hidden className="size-3.5 shrink-0" />
              <span>Providers</span>
            </DropdownMenuItem>
            <DropdownMenuLabel>
              <span className="flex items-center gap-1.5">
                <CompanyIcon service={activeGroup.name} />
                <span>{activeGroup.name}</span>
              </span>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuRadioGroup value={selected} onValueChange={choose}>
              {activeGroup.models.map((model) => (
                <ModelItem
                  key={model.id}
                  model={model}
                  isLocked={isLocked(model)}
                  isDisabled={isLocked(model) && !onConnect}
                />
              ))}
            </DropdownMenuRadioGroup>
          </>
        ) : (
          <>
            <DropdownMenuRadioGroup value={selected} onValueChange={choose}>
              <DropdownMenuRadioItem value={AUTO_MODEL}>
                <span className="flex w-full items-center gap-1.5">
                  <CompanyIcon modelId={AUTO_MODEL} />
                  <span>Auto</span>
                  <span className="ml-auto shrink-0 rounded bg-accent-soft px-1.5 py-0.5 text-[11px] font-normal text-accent">
                    Free
                  </span>
                </span>
                <ModelHint>Free models only</ModelHint>
              </DropdownMenuRadioItem>
              {ownModel && (
                <DropdownMenuRadioItem value={selected}>
                  <span className="flex items-center gap-1.5">
                    <CompanyIcon modelId={selected} label={ownModel} />
                    <span className="wrap-anywhere">{ownModel}</span>
                  </span>
                  <ModelHint>From your own account</ModelHint>
                </DropdownMenuRadioItem>
              )}
              {showFreePool && <ModelItem model={freePool} isLocked={false} isDisabled={false} />}
            </DropdownMenuRadioGroup>
            {groups.length > 0 && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuLabel>Providers</DropdownMenuLabel>
                {groups.map((group) => {
                  const hasSelected = group.models.some((model) => model.id === selected);
                  return (
                    <DropdownMenuItem
                      key={group.name}
                      onSelect={(event) => {
                        event.preventDefault();
                        setActiveProvider(group.name);
                      }}
                      className="flex items-center gap-1.5"
                    >
                      <CompanyIcon service={group.name} />
                      <span className="truncate font-medium">{group.name}</span>
                      {hasSelected && (
                        <span
                          aria-label="Selected"
                          className="size-1.5 shrink-0 rounded-full bg-accent"
                        />
                      )}
                      <span className="ml-auto shrink-0 text-xs text-fg-muted tabular-nums">
                        {group.models.length} · {summarizeProviderPrices(group.models)}
                      </span>
                      <ChevronRight aria-hidden className="size-3.5 shrink-0 text-fg-muted" />
                    </DropdownMenuItem>
                  );
                })}
              </>
            )}
            {onConnect && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={onConnect}>
                  {connected.length > 0 ? 'Use another model' : 'Connect your account'}
                </DropdownMenuItem>
              </>
            )}
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function providerOf(model: ModelInfo, connected: readonly ProviderId[]): string {
  if (
    !model.available &&
    connected.includes('anthropic') &&
    !connected.includes('openrouter') &&
    isClaude(model.id)
  ) {
    return 'Anthropic';
  }
  return model.service ?? 'Other';
}

function groupByProvider(
  models: readonly ModelInfo[],
  connected: readonly ProviderId[],
): ProviderGroup[] {
  const byName = new Map<string, ModelInfo[]>();
  for (const model of models) {
    const name = providerOf(model, connected);
    const list = byName.get(name);
    if (list) list.push(model);
    else byName.set(name, [model]);
  }
  const rank = (name: string) => {
    const index = PROVIDER_ORDER.indexOf(name);
    return index === -1 ? PROVIDER_ORDER.length : index;
  };
  return [...byName.entries()]
    .sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b))
    .map(([name, list]) => ({ name, models: list }));
}

function summarizeProviderPrices(models: readonly ModelInfo[]): string {
  const hasFree = models.some((model) => model.isFree);
  const prices = models
    .filter((model) => !model.isFree && model.priceIn !== undefined)
    .map((model) => model.priceIn!);
  if (prices.length === 0) return 'Free';
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  const range = min === max ? `${formatUsd(min)}/M` : `${formatUsd(min)}–${formatUsd(max)}/M`;
  return hasFree ? `Free · ${range}` : range;
}
