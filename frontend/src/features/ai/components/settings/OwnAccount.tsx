import { useState } from 'react';
import { useAuth } from '@/features/auth';
import { Button, toast } from '@/shared/ui';
import { useConnectedProviders } from '../../hooks/useAssistantAccount';
import { startOpenRouterConnection } from '../../openrouter/connectOpenRouter';
import { ConnectedAccount } from './ConnectedAccount';
import { PasteKeyForm } from './PasteKeyForm';

/** "Bring your own AI": who pays, and connecting or removing the user's own account. */
export function OwnAccount() {
  const connected = useConnectedProviders();
  const { status } = useAuth();
  const [isPasting, setIsPasting] = useState(false);

  const connect = () =>
    startOpenRouterConnection().catch(() =>
      toast.error('Could not open OpenRouter', {
        description: 'Your browser blocks what the sign-in needs. You can paste a key instead.',
      }),
    );

  return (
    <section className="mt-3 border-t border-border pt-5">
      <h3 className="font-medium">Your own AI account</h3>
      <p className="mt-0.5 max-w-prose text-pretty text-fg-muted">
        Without one, everyone shares a small budget, and a free model answers when it runs out. With
        your own account you get Claude for as long as you have credit. OpenRouter or Anthropic
        bills you for what you use. InnKI charges nothing.
      </p>

      {connected.length > 0 && (
        <ul className="mt-3 flex flex-col gap-2">
          {connected.map((provider) => (
            <ConnectedAccount key={provider} provider={provider} />
          ))}
        </ul>
      )}

      {isPasting ? (
        <PasteKeyForm onDone={() => setIsPasting(false)} />
      ) : (
        <div className="mt-3 flex flex-wrap gap-2">
          {!connected.includes('openrouter') && (
            <Button variant="primary" onClick={() => void connect()}>
              Connect OpenRouter
            </Button>
          )}
          <Button onClick={() => setIsPasting(true)}>Paste a key</Button>
        </div>
      )}

      <p className="mt-3 max-w-prose text-pretty text-fg-muted">
        {status === 'signed-in'
          ? 'Your key is stored encrypted in your InnKI account and works on all your devices.'
          : 'As a guest, your key stays in this tab only and is gone after a reload. Sign in to keep it.'}
      </p>
    </section>
  );
}
