import { finishFollowUp, useAuthReturnStore } from '../state/authReturnStore';
import { useAuth } from '../useAuth';
import { AuthDialog } from './AuthDialog';
import { SetPasswordDialog } from './SetPasswordDialog';

interface AuthReturnDialogProps {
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
      return null;
  }
}
