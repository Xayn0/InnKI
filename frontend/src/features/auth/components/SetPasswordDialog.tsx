import { useState, type SubmitEvent } from 'react';
import { Button, Dialog, DialogClose, DialogContent, DialogFooter, toast } from '@/shared/ui';
import { MIN_PASSWORD_LENGTH } from '../lib/authFailure';
import { newPasswordProblem, passwordProblem } from '../lib/validateFields';
import type { AuthUser } from '../model/types';
import { authStore } from '../state/authStore';
import { FormMessage } from './FormMessage';
import { PasswordField } from './PasswordField';
import { SignInAgain } from './SignInAgain';
import { useAuthAction } from './useAuthAction';
import { UsernameField } from './UsernameField';

interface SetPasswordDialogProps {
  user: AuthUser;
  /** False after a reset link: the user does not know the old password. */
  asksForCurrent: boolean;
  beforeLeaving: () => Promise<unknown>;
  onClose: () => void;
}

/** Changes the password, or sets the first one of an account that began with Google. */
export function SetPasswordDialog({
  user,
  asksForCurrent,
  beforeLeaving,
  onClose,
}: SetPasswordDialogProps) {
  const [problems, setProblems] = useState<{ current?: string | null; next?: string | null }>({});
  const [mustSignInAgain, setMustSignInAgain] = useState(false);
  const { isPending, error, run } = useAuthAction();
  const title = user.hasPassword ? 'Choose a new password' : 'Set a password';

  const submit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const current = String(values.get('current-password') ?? '');
    const next = String(values.get('new-password'));
    const found = {
      current: asksForCurrent ? passwordProblem(current) : null,
      next: newPasswordProblem(next),
    };
    setProblems(found);
    const invalidField = found.current ? 'current-password' : found.next ? 'new-password' : null;
    if (invalidField) {
      form.querySelector<HTMLInputElement>(`[name=${invalidField}]`)?.focus();
      return;
    }

    const result = await run(async () => {
      const { confirmPassword, setPassword } = authStore.getState();
      if (asksForCurrent) await confirmPassword(current);
      await setPassword(next);
    });
    if (result === 'sign_in_again') setMustSignInAgain(true);
    if (result !== 'done') return;
    toast.success('Your password is saved');
    onClose();
  };

  if (mustSignInAgain) {
    return (
      <Dialog open onOpenChange={onClose}>
        <DialogContent
          size="sm"
          title="Sign in again"
          description="You signed in a while ago. To change how you sign in, prove that it is you."
        >
          <SignInAgain
            user={user}
            beforeLeaving={beforeLeaving}
            onConfirmed={() => setMustSignInAgain(false)}
          />
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent size="sm" title={title} description={`For ${user.email}`}>
        <form onSubmit={(event) => void submit(event)} noValidate className="flex flex-col gap-4">
          <UsernameField email={user.email} />
          {asksForCurrent && (
            <PasswordField
              label="Current password"
              name="current-password"
              autoComplete="current-password"
              error={problems.current}
            />
          )}
          <PasswordField
            label="New password"
            name="new-password"
            autoComplete="new-password"
            error={problems.next}
            hint={`At least ${MIN_PASSWORD_LENGTH} characters`}
          />
          {error && <FormMessage tone="error">{error}</FormMessage>}
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="ghost">Cancel</Button>
            </DialogClose>
            <Button type="submit" variant="primary" loading={isPending}>
              Save password
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
