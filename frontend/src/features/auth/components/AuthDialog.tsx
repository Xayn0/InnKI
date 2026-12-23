/** Dialog for signing in, creating an account and getting a new password. */
import { useState } from 'react';
import { assertNever } from '@/shared/lib/assert';
import { Dialog, DialogContent } from '@/shared/ui';
import { CredentialsForm } from './CredentialsForm';
import { ForgotPasswordForm } from './ForgotPasswordForm';
import { FormMessage } from './FormMessage';
import { GoogleSection } from './GoogleSection';
import { InboxNotice } from './InboxNotice';

export type AuthView =
  /** The notice says why the dialog opened, when the user did not ask for it. */
  | { type: 'sign-in'; notice?: string }
  | { type: 'sign-up' }
  | { type: 'forgot-password'; notice?: string }
  | { type: 'inbox'; purpose: 'confirm' | 'reset'; email: string; isJustSent: boolean };

/** What the forms share, so that an address has to be typed only once. */
export interface AuthViewProps {
  email: string;
  onEmailChange: (email: string) => void;
  onViewChange: (view: AuthView) => void;
}

interface AuthDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Saves the open work before the page is left for Google. */
  beforeLeaving: () => Promise<unknown>;
  firstView?: AuthView;
}

export function AuthDialog({ open, onOpenChange, ...content }: AuthDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && <AuthDialogContent {...content} onSignedIn={() => onOpenChange(false)} />}
    </Dialog>
  );
}

interface AuthDialogContentProps extends Pick<AuthDialogProps, 'beforeLeaving' | 'firstView'> {
  onSignedIn: () => void;
}

/** Mounted only while the dialog is open, so it starts fresh each time. */
function AuthDialogContent({
  beforeLeaving,
  firstView = { type: 'sign-in' },
  onSignedIn,
}: AuthDialogContentProps) {
  const [view, setView] = useState<AuthView>(firstView);
  const [email, setEmail] = useState('');
  const shared = { email, onEmailChange: setEmail, onViewChange: setView };

  return (
    <DialogContent size="sm" {...describe(view)}>
      {'notice' in view && view.notice && (
        <div className="mb-4">
          <FormMessage tone="info">{view.notice}</FormMessage>
        </div>
      )}
      {(view.type === 'sign-in' || view.type === 'sign-up') && (
        <>
          <GoogleSection purpose="google" beforeLeaving={beforeLeaving} />
          <CredentialsForm mode={view.type} onSignedIn={onSignedIn} {...shared} />
        </>
      )}
      {view.type === 'forgot-password' && <ForgotPasswordForm {...shared} />}
      {view.type === 'inbox' && <InboxNotice view={view} onViewChange={setView} />}
    </DialogContent>
  );
}

function describe(view: AuthView): { title: string; description: string } {
  const benefit =
    'Your drafts and PDFs are saved to your account and open on every device you sign in on.';
  switch (view.type) {
    case 'sign-in':
      return { title: 'Sign in', description: benefit };
    case 'sign-up':
      return { title: 'Create an account', description: benefit };
    case 'forgot-password':
      return {
        title: 'Reset your password',
        description: 'You get an email with a link. Open it in this browser to set a new password.',
      };
    case 'inbox':
      return view.purpose === 'confirm'
        ? {
            title: 'Confirm your email',
            description: `Open the link in the email to ${view.email} to finish creating your account.`,
          }
        : {
            title: 'Look in your inbox',
            description: `If ${view.email} has an account, a link to set a new password is on its way. Open it in this browser.`,
          };
    default:
      return assertNever(view);
  }
}
