import { useState } from 'react';
import { useAuth } from '@/features/auth';
import { Button } from '@/shared/ui';
import { flushSessions } from '../../sessions/sessionStore';
import { useUiStore } from '../../state/uiStore';
import { useStorageStatus } from '../useStorageStatus';
import { SettingsRow } from './SettingsRow';

export function AccountSettings() {
  const { user, isAvailable } = useAuth();
  const openDialog = useUiStore((s) => s.openDialog);

  if (user) return <SignedInAccount email={user.email} />;
  return (
    <SettingsRow
      title="Saved in this browser only"
      description={
        isAvailable
          ? 'Clearing the browser’s data deletes your drafts. Sign in to keep them safe and open them on every device.'
          : 'Clearing the browser’s data deletes your drafts. This version of InnKI has no accounts.'
      }
    >
      {isAvailable && (
        <Button variant="primary" onClick={() => openDialog({ type: 'sign-in' })}>
          Sign in
        </Button>
      )}
    </SettingsRow>
  );
}

function SignedInAccount({ email }: { email: string }) {
  const { signOut } = useAuth();
  const { label } = useStorageStatus();
  const openDialog = useUiStore((s) => s.openDialog);
  const [isSigningOut, setIsSigningOut] = useState(false);

  // Everything is saved first: without the account, nothing can be written to it any more.
  const saveAndSignOut = async () => {
    setIsSigningOut(true);
    const unsaved = await flushSessions();
    if (unsaved.length > 0) openDialog({ type: 'sign-out-unsaved' });
    else await signOut();
  };

  return (
    <SettingsRow
      title={email}
      description={`${label}. Your drafts and PDFs open on every device you sign in on.`}
    >
      <Button loading={isSigningOut} onClick={() => void saveAndSignOut()}>
        Sign out
      </Button>
    </SettingsRow>
  );
}
