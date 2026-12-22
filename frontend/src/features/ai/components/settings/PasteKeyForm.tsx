import { useId, useState, type FormEvent } from 'react';
import { Button, Input, toast } from '@/shared/ui';
import { toFailure } from '../../api/AssistantError';
import { detectProvider } from '../../lib/detectProvider';
import { connectKey } from '../../state/connectionStore';
import { PROVIDER_NAMES } from './providerNames';

/** Accepts an OpenRouter or Anthropic key. Its prefix tells which one it is. */
export function PasteKeyForm({ onDone }: { onDone: () => void }) {
  const [apiKey, setApiKey] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const id = useId();

  const save = async (event: FormEvent) => {
    event.preventDefault();
    const key = apiKey.trim();
    const provider = detectProvider(key);
    if (!provider) {
      setError(
        'This is not a complete key. OpenRouter keys start with sk-or-, Anthropic keys with sk-ant-.',
      );
      return;
    }
    setIsSaving(true);
    try {
      await connectKey({ provider, apiKey: key });
      toast.success(`${PROVIDER_NAMES[provider]} is connected`);
      onDone();
    } catch (failure) {
      setError(toFailure(failure).message);
      setIsSaving(false);
    }
  };

  return (
    <form onSubmit={(event) => void save(event)} className="mt-3">
      <label htmlFor={id} className="mb-1 block">
        OpenRouter or Anthropic key
      </label>
      <div className="flex gap-2">
        <Input
          id={id}
          type="password"
          autoComplete="off"
          autoFocus
          spellCheck={false}
          value={apiKey}
          aria-invalid={error !== null}
          aria-describedby={error === null ? undefined : `${id}-error`}
          onChange={(event) => {
            setApiKey(event.target.value);
            setError(null);
          }}
        />
        <Button type="submit" variant="primary" loading={isSaving} disabled={apiKey.trim() === ''}>
          Save
        </Button>
        <Button variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
      {error && (
        <p id={`${id}-error`} role="alert" className="mt-1.5 text-pretty text-danger">
          {error}
        </p>
      )}
    </form>
  );
}
