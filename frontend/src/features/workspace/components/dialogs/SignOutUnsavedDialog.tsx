import { failureMessage, useAuth } from '@/features/auth';
import { ConfirmDialog, toast } from '@/shared/ui';

interface SignOutUnsavedDialogProps {
  place: 'here' | 'everywhere';
  onClose: () => void;
}

/** Asked before signing out while some changes have not reached the account. */
export function SignOutUnsavedDialog({ place, onClose }: SignOutUnsavedDialogProps) {
  const { signOut } = useAuth();
  const leave = () => {
    signOut(place).catch((error: unknown) =>
      toast.error('You are still signed in', { description: failureMessage(error) }),
    );
  };
  return (
    <ConfirmDialog
      open
      onOpenChange={onClose}
      title="Sign out with unsaved changes?"
      description="Your latest changes could not be saved to your account. After you sign out, you can keep them as separate drafts in this browser."
      confirmLabel="Sign out anyway"
      onConfirm={leave}
    />
  );
}
