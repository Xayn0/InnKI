import { ChevronDown } from 'lucide-react';
import { useRef } from 'react';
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
import { useConnectedProviders } from '../../hooks/useAssistantAccount';
import type { ModelInfo } from '../../protocol';
import { needsOwnAccount, refreshModels, useModelStore } from '../../state/modelStore';
import { AUTO_MODEL, useSettingsStore } from '../../state/settingsStore';
import { CompanyIcon } from './CompanyIcon';
import { ModelHint, ModelItem } from './ModelItem';
import { modelLabel, ownModelName } from './modelLabel';

interface ModelPickerProps {
  /** Shows where to connect AI accounts and use their models. Leave it out where that is on screen. */
  onConnect?: () => void;
}

/** Chooses the model for the next questions. Those that cannot answer yet say what they need. */
export function ModelPicker({ onConnect }: ModelPickerProps) {
  const models = useModelStore((state) => state.models);
  const selected = useSettingsStore((state) => state.model);
  const setModel = useSettingsStore((state) => state.setModel);
  const connected = useConnectedProviders();
  const label = modelLabel(selected, models);
  const ownModel = ownModelName(selected);
  const isLocked = (model: ModelInfo) => needsOwnAccount(model, connected);
  const menu = useRef<HTMLDivElement>(null);

  const onOpenChange = (isOpen: boolean) => {
    if (!isOpen) return;
    // The server may have got another key since the list was loaded.
    void refreshModels();
    // The list is longer than the menu, which has its size only in the next frame.
    requestAnimationFrame(() => {
      menu.current?.querySelector('[aria-checked="true"]')?.scrollIntoView({ block: 'center' });
    });
  };

  const choose = (id: string) => {
    const model = models.find((candidate) => candidate.id === id);
    if (model && isLocked(model)) onConnect?.();
    else setModel(id);
  };
  const listItems = (group: readonly ModelInfo[]) =>
    group.map((model) => (
      <ModelItem
        key={model.id}
        model={model}
        isLocked={isLocked(model)}
        isDisabled={isLocked(model) && !onConnect}
      />
    ));
  const free = models.filter((model) => model.isFree && (model.available || model.id === selected));
  const others = models.filter(
    (model) => !model.isFree && (!isLocked(model) || model.id === selected),
  );
  const current = models.find((model) => model.id === selected);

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
          <span className="truncate">{label}</span>
          <ChevronDown aria-hidden className="size-3.5! shrink-0" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        ref={menu}
        className="max-h-[min(30rem,var(--radix-dropdown-menu-content-available-height))] w-72"
      >
        <DropdownMenuRadioGroup value={selected} onValueChange={choose}>
          <DropdownMenuRadioItem value={AUTO_MODEL}>
            <span className="flex items-center gap-1.5">
              <CompanyIcon modelId={AUTO_MODEL} />
              Auto
            </span>
            <ModelHint>The best model available</ModelHint>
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
          {others.length > 0 && <DropdownMenuLabel>Claude</DropdownMenuLabel>}
          {listItems(others)}
          {free.length > 0 && <DropdownMenuLabel>Free</DropdownMenuLabel>}
          {listItems(free)}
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
