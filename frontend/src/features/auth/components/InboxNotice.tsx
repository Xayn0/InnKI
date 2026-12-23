import { useState } from 'react';
import { Button, DialogFooter } from '@/shared/ui';
import { authStore } from '../state/authStore';
import type { AuthView } from './AuthDialog';
import { FormMessage } from './FormMessage';
import { useAuthAction } from './useAuthAction';
import { useCooldown } from './useCooldown';

interface InboxNoticeProps {
  view: Extract<AuthView, { type: 'inbox' }>;
  onViewChange: (view: AuthView) => void;
}

/** Supabase sends one email per minute and address. */
const SECONDS_BETWEEN_EMAILS = 60;

/** Everything goes on in the user's inbox. What if nothing arrives there? */
export function InboxNotice({ view, onViewChange }: InboxNoticeProps) {
  const { purpose, email, isJustSent } = view;
  const { isPending, error, run } = useAuthAction();
  const { remaining, restart } = useCooldown(SECONDS_BETWEEN_EMAILS, isJustSent);
  const [isSentAgain, setIsSentAgain] = useState(false);

  const sendAgain = async () => {
    setIsSentAgain(false);
    const { sendConfirmation, sendPasswordReset } = authStore.getState();
    const send = purpose === 'confirm' ? sendConfirmation : sendPasswordReset;
    if ((await run(() => send(email))) !== 'done') return;
    setIsSentAgain(true);
    restart();
  };

  return (
    <>
      <p className="text-pretty text-fg-muted">
        Nothing there after a few minutes? Look in the spam folder.{' '}
        {purpose === 'confirm' &&
          'If you already have an account with this address, you get no email. Sign in, or reset your password.'}
      </p>
      <div className="mt-3 flex flex-col gap-3 empty:hidden">
        {isSentAgain && (
          <FormMessage tone="info">Sent again. Only the newest link works.</FormMessage>
        )}
        {error && <FormMessage tone="error">{error}</FormMessage>}
      </div>
      <DialogFooter>
        <Button
          variant="ghost"
          loading={isPending}
          disabled={remaining > 0}
          onClick={() => void sendAgain()}
          className="tabular-nums"
        >
          {remaining > 0 ? `Send again in ${remaining} s` : 'Send again'}
        </Button>
        <Button variant="primary" onClick={() => onViewChange({ type: 'sign-in' })}>
          Back to sign in
        </Button>
      </DialogFooter>
    </>
  );
}
