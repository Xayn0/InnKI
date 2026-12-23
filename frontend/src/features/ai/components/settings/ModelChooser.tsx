import { useState, type ReactNode } from 'react';
import { Command, defaultFilter } from 'cmdk';
import { Check } from 'lucide-react';
import { Spinner } from '@/shared/ui';
import { useOwnModels } from '../../hooks/useOwnModels';
import { ownModelId, type ProviderId } from '../../protocol';
import { useSettingsStore } from '../../state/settingsStore';

interface ModelChooserProps {
  provider: ProviderId;
  onChosen: () => void;
}

/** Marks the entry for a name that the user has typed. No model is called like that. */
const TYPED = 'typed ';

/**
 * All models of one of the user's accounts, to search or to choose from. Any other name works, too:
 * not every provider lists all of its models.
 */
export function ModelChooser({ provider, onChosen }: ModelChooserProps) {
  const list = useOwnModels(provider);
  const selected = useSettingsStore((state) => state.model);
  const setModel = useSettingsStore((state) => state.setModel);
  const [search, setSearch] = useState('');
  const models = list.status === 'ready' ? list.models : [];
  const typed = search.trim();
  const isListed = models.some(({ id }) => id === typed);

  const choose = (model: string) => {
    setModel(ownModelId(provider, model));
    onChosen();
  };

  return (
    <Command
      label="Models"
      filter={(value, query, keywords) =>
        value.startsWith(TYPED)
          ? 0.01
          : defaultFilter([value, ...(keywords ?? [])].join(' '), query)
      }
      className="mt-2 overflow-hidden rounded-md border border-border-strong"
    >
      <Command.Input
        autoFocus
        value={search}
        onValueChange={setSearch}
        placeholder="Search, or type the name of any model"
        className="h-9 w-full bg-surface-raised px-2.5 text-sm outline-none placeholder:text-fg-muted pointer-coarse:h-11 pointer-coarse:text-base"
      />
      <Command.List className="max-h-56 overflow-y-auto overscroll-contain border-t border-border p-1">
        {list.status === 'loading' && (
          <p className="flex items-center gap-2 px-2 py-1.5 text-fg-muted">
            <Spinner label="Loading the models" /> Loading the models
          </p>
        )}
        {list.status === 'failed' && (
          <p role="alert" className="px-2 py-1.5 text-pretty text-danger">
            {list.message}
          </p>
        )}
        {models.map(({ id, label }) => (
          <ModelItem
            key={id}
            value={id}
            keywords={[label]}
            isSelected={selected === ownModelId(provider, id)}
            onSelect={() => choose(id)}
          >
            {label}
            {label !== id && <span className="block truncate text-xs text-fg-muted">{id}</span>}
          </ModelItem>
        ))}
        {typed !== '' && !isListed && (
          <ModelItem value={TYPED + typed} isSelected={false} onSelect={() => choose(typed)}>
            Use “{typed}”
          </ModelItem>
        )}
      </Command.List>
    </Command>
  );
}

interface ModelItemProps {
  value: string;
  keywords?: string[];
  isSelected: boolean;
  onSelect: () => void;
  children: ReactNode;
}

function ModelItem({ value, keywords, isSelected, onSelect, children }: ModelItemProps) {
  return (
    <Command.Item
      value={value}
      keywords={keywords}
      onSelect={onSelect}
      className="flex min-h-8 cursor-default items-center gap-2 rounded-sm px-2 py-1 select-none data-[selected=true]:bg-surface-hover pointer-coarse:min-h-11"
    >
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {isSelected && <Check aria-label="In use" className="size-4 shrink-0 text-accent" />}
    </Command.Item>
  );
}
