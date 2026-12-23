import { useState } from 'react';
import { failureMessage, useAuth } from '@/features/auth';
import { Button, SettingsRow, toast } from '@/shared/ui';
import { flushSessions } from '../../sessions/sessionStore';
import { useUiStore } from '../../state/uiStore';
import { useStorageStatus } from '../useStorageStatus';

type Place = 'here' | 'everywhere';

export function SignOutSection() {
  const { signOut } = useAuth();
  const { label } = useStorageStatus();
  const openDialog = useUiStore((s) => s.openDialog);
  const [leaving, setLeaving] = useState<Place | null>(null);

  // Everything is saved first: without the account, nothing can be written to it any more.
  const saveAndSignOut = async (place: Place) => {
    setLeaving(place);
    try {
      const unsaved = await flushSessions();
      if (unsaved.length > 0) openDialog({ type: 'sign-out-unsaved', place });
      else await signOut(place);
    } catch (error) {
      toast.error('You are still signed in', { description: failureMessage(error) });
    } finally {
      setLeaving(null);
    }
  };

  return (
    <SettingsRow
      title="Sign out"
      description={`${label}. Signing out everywhere helps when you have lost a device. It can take up to an hour there.`}
    >
      <div className="flex flex-wrap gap-2">
        <Button
          loading={leaving === 'here'}
          disabled={leaving !== null}
          onClick={() => void saveAndSignOut('here')}
        >
          Sign out
        </Button>
        <Button
          variant="ghost"
          loading={leaving === 'everywhere'}
          disabled={leaving !== null}
          onClick={() => void saveAndSignOut('everywhere')}
        >
          Sign out everywhere
        </Button>
      </div>
    </SettingsRow>
  );
}
