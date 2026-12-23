import { useState } from 'react';
import { useAuth } from '@/features/auth';
import { Button, toast } from '@/shared/ui';
import { useConnectedProviders } from '../../hooks/useAssistantAccount';
import { startOpenRouterConnection } from '../../openrouter/connectOpenRouter';
import type { ProviderId } from '../../protocol';
import { AddAccountForm } from './AddAccountForm';
import { ConnectedAccount } from './ConnectedAccount';

/** "Bring your own AI": who pays, the user's accounts and their models, and connecting more. */
export function OwnAccount() {
  const connected = useConnectedProviders();
  const { status } = useAuth();
  const [isAdding, setIsAdding] = useState(false);
  /** The account whose models are listed. */
  const [choosing, setChoosing] = useState<ProviderId | null>(null);

  const connect = () =>
    startOpenRouterConnection().catch(() =>
      toast.error('Could not open OpenRouter', {
        description: 'Your browser blocks what the sign-in needs. You can paste a key instead.',
      }),
    );

  return (
    <section className="mt-3 border-t border-border pt-5">
      <h3 className="font-medium">Your own AI accounts</h3>
      <p className="mt-0.5 max-w-prose text-pretty text-fg-muted">
        Use any model from any provider with your own key. The provider bills you for what you use,
        and InnKI charges nothing. Without an account, everyone shares a small budget, and a free
        model answers when it runs out.
      </p>

      {connected.length > 0 && (
        <ul className="mt-3 flex flex-col gap-2">
          {connected.map((provider) => (
            <ConnectedAccount
              key={provider}
              provider={provider}
              isChoosing={choosing === provider}
              onChoosingChange={(isChoosing) => setChoosing(isChoosing ? provider : null)}
            />
          ))}
        </ul>
      )}

      {isAdding ? (
        <AddAccountForm
          onConnected={(provider) => {
            setIsAdding(false);
            // The next step, and the list also shows whether the key works.
            setChoosing(provider);
          }}
          onCancel={() => setIsAdding(false)}
        />
      ) : (
        <div className="mt-3 flex flex-wrap gap-2">
          {!connected.includes('openrouter') && (
            <Button variant="primary" onClick={() => void connect()}>
              Connect OpenRouter
            </Button>
          )}
          <Button onClick={() => setIsAdding(true)}>Paste a key</Button>
        </div>
      )}

      <p className="mt-3 max-w-prose text-pretty text-fg-muted">
        {status === 'signed-in'
          ? 'Your keys are stored encrypted in your InnKI account and work on all your devices.'
          : 'As a guest, your keys stay in this tab only and are gone after a reload. Sign in to keep them.'}
      </p>
    </section>
  );
}
