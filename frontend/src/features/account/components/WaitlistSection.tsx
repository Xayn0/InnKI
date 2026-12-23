import { useState } from 'react';
import type { AuthUser } from '@/features/auth';
import { Button, SettingsRow, toast } from '@/shared/ui';
import { joinWaitlist, leaveWaitlist, useWaitlist } from '../state/waitlistStore';

interface WaitlistSectionProps {
  user: AuthUser;
  /** Then there is nothing to join any more, but there may still be a list to leave. */
  hasPro: boolean;
}

/** Takes the place of an upgrade, which does not exist yet. It promises nothing but one email. */
export function WaitlistSection({ user, hasPro }: WaitlistSectionProps) {
  const waitlist = useWaitlist();
  const [isSaving, setIsSaving] = useState(false);
  const isOnList = waitlist.status === 'ready' && waitlist.value !== null;

  const toggle = async () => {
    setIsSaving(true);
    const isSaved = await (isOnList ? leaveWaitlist : joinWaitlist)(user.id);
    setIsSaving(false);
    if (!isSaved) {
      toast.error('The waitlist could not be changed', { description: 'Try again in a moment.' });
    }
  };

  if (hasPro && !isOnList) return null;
  return (
    <SettingsRow
      title="Pro is planned"
      description={
        isOnList
          ? 'You are on the waitlist. You get one email when Pro is available.'
          : 'It is not available yet. Join the waitlist to get one email when it is.'
      }
    >
      <Button
        loading={isSaving}
        disabled={waitlist.status !== 'ready'}
        onClick={() => void toggle()}
      >
        {isOnList ? 'Leave the waitlist' : 'Join the waitlist'}
      </Button>
    </SettingsRow>
  );
}
