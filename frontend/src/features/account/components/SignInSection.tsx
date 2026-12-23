import { useState } from 'react';
import { SetPasswordDialog, type AuthUser } from '@/features/auth';
import { Button, SettingsRow } from '@/shared/ui';

interface SignInSectionProps {
  user: AuthUser;
  saveDocuments: () => Promise<unknown>;
}

/** How the user signs in, and their password. */
export function SignInSection({ user, saveDocuments }: SignInSectionProps) {
  const [isChanging, setIsChanging] = useState(false);
  return (
    <SettingsRow title="How you sign in" description={describe(user)}>
      <Button onClick={() => setIsChanging(true)}>
        {user.hasPassword ? 'Change password' : 'Set a password'}
      </Button>
      {isChanging && (
        <SetPasswordDialog
          user={user}
          asksForCurrent={user.hasPassword}
          beforeLeaving={saveDocuments}
          onClose={() => setIsChanging(false)}
        />
      )}
    </SettingsRow>
  );
}

function describe({ hasPassword, hasGoogle }: AuthUser): string {
  if (hasPassword && hasGoogle) return 'With Google, or with your email and password.';
  if (hasGoogle) return 'With Google. A password lets you sign in without it as well.';
  return 'With your email and password.';
}
