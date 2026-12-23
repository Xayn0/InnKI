/**
 * What comes next after returning from Google or from a link in an email, when there is something left
 * to do. Mount it once in the app shell.
 */
import { finishFollowUp, useAuthReturnStore } from '../state/authReturnStore';
import { useAuth } from '../useAuth';
import { AuthDialog } from './AuthDialog';
import { SetPasswordDialog } from './SetPasswordDialog';

interface AuthReturnDialogProps {
  /** Saves the open work before the page is left for Google. */
  beforeLeaving: () => Promise<unknown>;
}

export function AuthReturnDialog({ beforeLeaving }: AuthReturnDialogProps) {
  const { user } = useAuth();
  const followUp = useAuthReturnStore((s) => s.followUp);

  switch (followUp?.type) {
    case 'sign-in':
    case 'forgot-password':
      return (
        <AuthDialog
          open
          onOpenChange={finishFollowUp}
          beforeLeaving={beforeLeaving}
          firstView={followUp}
        />
      );
    case 'new-password':
      return (
        user && (
          <SetPasswordDialog
            user={user}
            asksForCurrent={false}
            beforeLeaving={beforeLeaving}
            onClose={finishFollowUp}
          />
        )
      );
    default:
      // The workspace takes care of going back to the settings.
      return null;
  }
}
