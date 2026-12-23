import { ChevronDown } from 'lucide-react';
import { PROVIDER_IDS, PROVIDERS } from '../../lib/providers';
import type { ProviderId } from '../../protocol';

interface ProviderSelectProps {
  id: string;
  value: ProviderId;
  onChange: (provider: ProviderId) => void;
}

/** The browser's own list, which is the easiest one to use on a phone. */
export function ProviderSelect({ id, value, onChange }: ProviderSelectProps) {
  return (
    <div className="relative">
      <select
        id={id}
        value={value}
        onChange={(event) => {
          const chosen = PROVIDER_IDS.find((provider) => provider === event.target.value);
          if (chosen) onChange(chosen);
        }}
        className="h-8 w-full appearance-none rounded-md border border-border-strong bg-surface-raised pr-8 pl-2.5 text-sm transition-colors duration-100 hover:border-fg-subtle focus-visible:border-accent focus-visible:outline-1 focus-visible:-outline-offset-1 pointer-coarse:h-10 pointer-coarse:text-base"
      >
        {PROVIDER_IDS.map((provider) => (
          <option key={provider} value={provider}>
            {PROVIDERS[provider].name}
          </option>
        ))}
      </select>
      <ChevronDown
        aria-hidden
        className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-fg-muted"
      />
    </div>
  );
}
