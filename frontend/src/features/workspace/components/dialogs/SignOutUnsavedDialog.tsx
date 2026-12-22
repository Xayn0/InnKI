import { useAuth } from '@/features/auth';
import { ConfirmDialog } from '@/shared/ui';

/** Asked before signing out while some changes have not reached the account. */
export function SignOutUnsavedDialog({ onClose }: { onClose: () => void }) {
  const { signOut } = useAuth();
  return (
    <ConfirmDialog
      open
      onOpenChange={onClose}
      title="Sign out with unsaved changes?"
      description="Your latest changes could not be saved to your account. If you sign out now, they are kept as separate drafts in this browser."
      confirmLabel="Sign out anyway"
      onConfirm={() => void signOut()}
    />
  );
}
