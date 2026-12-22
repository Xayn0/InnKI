/** Dialog for signing in or creating an account. */
import { Button, Dialog, DialogClose, DialogContent, DialogFooter } from '@/shared/ui';
import { AuthForm } from './AuthForm';
import { useAuthForm } from './useAuthForm';

interface AuthDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function AuthDialog({ open, onOpenChange }: AuthDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && <AuthDialogContent onSignedIn={() => onOpenChange(false)} />}
    </Dialog>
  );
}

/** Mounted only while the dialog is open, so the form starts fresh each time. */
function AuthDialogContent({ onSignedIn }: { onSignedIn: () => void }) {
  const form = useAuthForm(onSignedIn);

  if (form.unconfirmedEmail) {
    return (
      <DialogContent
        size="sm"
        title="Confirm your email"
        description={`We sent a link to ${form.unconfirmedEmail}. Open it to finish creating your account.`}
      >
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="primary">Done</Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    );
  }

  return (
    <DialogContent
      size="sm"
      title={form.mode === 'sign-in' ? 'Sign in' : 'Create an account'}
      description="Your drafts and PDFs are saved to your account and open on every device you sign in on."
    >
      <AuthForm form={form} />
    </DialogContent>
  );
}
