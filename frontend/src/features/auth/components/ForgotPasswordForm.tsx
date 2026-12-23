import { useState, type SubmitEvent } from 'react';
import { Button, DialogFooter } from '@/shared/ui';
import { emailProblem } from '../lib/validateFields';
import { authStore } from '../state/authStore';
import type { AuthViewProps } from './AuthDialog';
import { AuthField } from './AuthField';
import { FormMessage } from './FormMessage';
import { useAuthAction } from './useAuthAction';

/** Sends a link to set a new password. It does not say whether the address has an account. */
export function ForgotPasswordForm({ email, onEmailChange, onViewChange }: AuthViewProps) {
  const [problem, setProblem] = useState<string | null>(null);
  const { isPending, error, run } = useAuthAction();

  const submit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const address = email.trim();
    const found = emailProblem(address);
    setProblem(found);
    if (found) {
      event.currentTarget.querySelector('input')?.focus();
      return;
    }
    const result = await run(() => authStore.getState().sendPasswordReset(address));
    if (result === 'done') {
      onViewChange({ type: 'inbox', purpose: 'reset', email: address, isJustSent: true });
    }
  };

  return (
    <form onSubmit={(event) => void submit(event)} noValidate className="flex flex-col gap-4">
      <AuthField
        label="Email"
        name="email"
        type="email"
        autoComplete="email"
        spellCheck={false}
        value={email}
        onChange={(event) => onEmailChange(event.target.value)}
        error={problem}
      />
      {error && <FormMessage tone="error">{error}</FormMessage>}
      <DialogFooter>
        <Button variant="ghost" onClick={() => onViewChange({ type: 'sign-in' })}>
          Back to sign in
        </Button>
        <Button type="submit" variant="primary" loading={isPending}>
          Send link
        </Button>
      </DialogFooter>
    </form>
  );
}
