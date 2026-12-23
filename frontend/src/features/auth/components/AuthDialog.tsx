/** Dialog for signing in, creating an account and getting a new password. */
import { useRef, useState } from 'react';
import { assertNever } from '@/shared/lib/assert';
import { LEGAL_PAGES } from '@/shared/lib/legalPages';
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
  const [hasAcceptedTerms, setHasAcceptedTerms] = useState(false);
  const [termsError, setTermsError] = useState<string | null>(null);
  const termsRef = useRef<HTMLInputElement>(null);

  const changeView = (next: AuthView) => {
    setHasAcceptedTerms(false);
    setTermsError(null);
    setView(next);
  };
  const checkTerms = () => {
    if (hasAcceptedTerms) {
      setTermsError(null);
      return true;
    }
    setTermsError('Confirm that you are at least 16 and accept the terms.');
    termsRef.current?.focus();
    return false;
  };
  const shared = { email, onEmailChange: setEmail, onViewChange: changeView };
  const isSignUp = view.type === 'sign-up';

  return (
    <DialogContent size="sm" {...describe(view)}>
      {'notice' in view && view.notice && (
        <div className="mb-4">
          <FormMessage tone="info">{view.notice}</FormMessage>
        </div>
      )}
      {isSignUp && (
        <div className="mb-4 flex flex-col gap-2">
          <label className="flex cursor-pointer items-start gap-2.5 text-xs text-pretty text-fg-muted">
            <input
              ref={termsRef}
              type="checkbox"
              checked={hasAcceptedTerms}
              aria-invalid={termsError ? true : undefined}
              aria-describedby={termsError ? 'signup-terms-error' : undefined}
              onChange={(event) => {
                setHasAcceptedTerms(event.target.checked);
                if (event.target.checked) setTermsError(null);
              }}
              className="mt-0.5 size-4 shrink-0 cursor-pointer accent-accent"
            />
            <span>
              I am at least 16, accept the{' '}
              <a href={LEGAL_PAGES.terms} target="_blank" rel="noreferrer" className="underline">
                terms
              </a>
              , and have read the{' '}
              <a href={LEGAL_PAGES.privacy} target="_blank" rel="noreferrer" className="underline">
                privacy page
              </a>
              .
            </span>
          </label>
          {termsError && (
            <div id="signup-terms-error">
              <FormMessage tone="error">{termsError}</FormMessage>
            </div>
          )}
        </div>
      )}
      {(view.type === 'sign-in' || isSignUp) && (
        <>
          <GoogleSection
            purpose="google"
            beforeLeaving={beforeLeaving}
            onBeforeSubmit={isSignUp ? checkTerms : undefined}
          />
          <CredentialsForm
            mode={view.type}
            onSignedIn={onSignedIn}
            onBeforeSubmit={isSignUp ? checkTerms : undefined}
            {...shared}
          />
        </>
      )}
      {view.type === 'forgot-password' && <ForgotPasswordForm {...shared} />}
      {view.type === 'inbox' && <InboxNotice view={view} onViewChange={changeView} />}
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
