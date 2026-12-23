import { useId, useState, type FormEvent } from 'react';
import { ExternalLink } from 'lucide-react';
import { Button, Input } from '@/shared/ui';
import { toFailure } from '../../api/AssistantError';
import { detectProvider, PROVIDERS } from '../../lib/providers';
import type { ProviderId } from '../../protocol';
import { connectKey } from '../../state/connectionStore';
import { Field } from './Field';
import { ProviderSelect } from './ProviderSelect';

interface AddAccountFormProps {
  onConnected: (provider: ProviderId) => void;
  onCancel: () => void;
}

/** Connects any AI account with its key. Most keys tell which provider they belong to. */
export function AddAccountForm({ onConnected, onCancel }: AddAccountFormProps) {
  const [provider, setProvider] = useState<ProviderId>('openrouter');
  const [apiKey, setApiKey] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const id = useId();
  const isCustom = provider === 'custom';
  const isComplete = apiKey.trim() !== '' && (!isCustom || baseUrl.trim() !== '');

  const enterKey = (value: string) => {
    setApiKey(value);
    setError(null);
    const detected = detectProvider(value.trim());
    // A service of the user's own may hand out keys that look like those of another one.
    if (detected && !isCustom) setProvider(detected);
  };

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setIsSaving(true);
    try {
      const address = isCustom ? { baseUrl: baseUrl.trim() } : {};
      await connectKey({ provider, apiKey: apiKey.trim(), ...address });
      onConnected(provider);
    } catch (failure) {
      setError(toFailure(failure).message);
      setIsSaving(false);
    }
  };

  return (
    <form
      onSubmit={(event) => void save(event)}
      className="mt-3 flex flex-col gap-3 rounded-lg border border-border p-3"
    >
      <Field id={`${id}-key`} label="API key" aside={<KeyLink provider={provider} />}>
        <Input
          id={`${id}-key`}
          type="password"
          autoComplete="off"
          autoFocus
          spellCheck={false}
          value={apiKey}
          aria-invalid={error !== null}
          aria-describedby={error === null ? undefined : `${id}-error`}
          onChange={(event) => enterKey(event.target.value)}
        />
      </Field>
      <Field id={`${id}-provider`} label="Provider">
        <ProviderSelect id={`${id}-provider`} value={provider} onChange={setProvider} />
      </Field>
      {isCustom && (
        <Field id={`${id}-address`} label="Address">
          <Input
            id={`${id}-address`}
            type="url"
            inputMode="url"
            placeholder="https://example.com/v1"
            value={baseUrl}
            onChange={(event) => setBaseUrl(event.target.value)}
          />
          <p className="mt-1 text-xs text-pretty text-fg-muted">
            Any service with an OpenAI-compatible API works. Leave out “/chat/completions”.
          </p>
        </Field>
      )}
      {error && (
        <p id={`${id}-error`} role="alert" className="text-pretty text-danger">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" loading={isSaving} disabled={!isComplete}>
          Connect
        </Button>
      </div>
    </form>
  );
}

function KeyLink({ provider }: { provider: ProviderId }) {
  const { keyUrl, name } = PROVIDERS[provider];
  if (!keyUrl) return null;
  return (
    <a
      href={keyUrl}
      target="_blank"
      rel="noreferrer"
      className="flex items-center gap-1 rounded-sm text-accent hover:underline pointer-coarse:py-2.5"
    >
      Get a key from {name}
      <ExternalLink aria-hidden className="size-3.5" />
    </a>
  );
}
