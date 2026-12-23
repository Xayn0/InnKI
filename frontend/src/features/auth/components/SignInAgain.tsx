import { useEffect, useState, type SubmitEvent } from 'react';
import { Button, DialogFooter } from '@/shared/ui';
import { passwordProblem } from '../lib/validateFields';
import type { AuthUser } from '../model/types';
import { authStore } from '../state/authStore';
import { loadSignInMethods, useSignInMethodsStore } from '../state/signInMethodsStore';
import { FormMessage } from './FormMessage';
import { GoogleButton } from './GoogleButton';
import { PasswordField } from './PasswordField';
import { useAuthAction } from './useAuthAction';
import { UsernameField } from './UsernameField';

interface SignInAgainProps {
  user: AuthUser;
  /** Saves the open work before the page is left for Google. The user comes back to the settings. */
  beforeLeaving: () => Promise<unknown>;
  /** Called after the password was right. */
  onConfirmed: () => void;
}

/** Proves that it is still the owner of the account who is asking. For the inside of a dialog. */
export function SignInAgain({ user, beforeLeaving, onConfirmed }: SignInAgainProps) {
  const isGoogleEnabled = useSignInMethodsStore((s) => s.google);
  useEffect(() => void loadSignInMethods(), []);
  const [problem, setProblem] = useState<string | null>(null);
  const { isPending, error, run } = useAuthAction();

  const submit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const password = String(new FormData(event.currentTarget).get('password'));
    const found = passwordProblem(password);
    setProblem(found);
    if (found) return;
    const result = await run(() => authStore.getState().confirmPassword(password));
    if (result === 'done') onConfirmed();
  };

  return (
    <div className="flex flex-col gap-4">
      {user.hasGoogle && isGoogleEnabled && (
        <GoogleButton purpose="again" beforeLeaving={beforeLeaving} />
      )}
      {user.hasPassword && (
        <form onSubmit={(event) => void submit(event)} noValidate className="flex flex-col gap-4">
          <UsernameField email={user.email} />
          <PasswordField
            label="Password"
            name="password"
            autoComplete="current-password"
            error={problem}
          />
          {error && <FormMessage tone="error">{error}</FormMessage>}
          <DialogFooter>
            <Button type="submit" variant="primary" loading={isPending}>
              Continue
            </Button>
          </DialogFooter>
        </form>
      )}
    </div>
  );
}
