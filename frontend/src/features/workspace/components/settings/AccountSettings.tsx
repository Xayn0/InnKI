import {
  DataSection,
  DeleteAccountSection,
  PlanSection,
  ProfileSection,
  ReadingSection,
  SignInSection,
} from '@/features/account';
import { useAuth } from '@/features/auth';
import { LEGAL_PAGES } from '@/shared/lib/legalPages';
import { Button, SettingsRow } from '@/shared/ui';
import { flushSessions } from '../../sessions/sessionStore';
import { useUiStore } from '../../state/uiStore';
import { SignOutSection } from './SignOutSection';

export function AccountSettings() {
  const { user } = useAuth();
  return (
    <>
      {user ? (
        <>
          <ProfileSection email={user.email} />
          <PlanSection user={user} />
          <SignInSection user={user} saveDocuments={flushSessions} />
          <DataSection user={user} saveDocuments={flushSessions} />
          <ReadingSection user={user} />
          <SignOutSection />
          <DeleteAccountSection user={user} saveDocuments={flushSessions} />
        </>
      ) : (
        <>
          <GuestSection />
          <DataSection user={null} saveDocuments={flushSessions} />
        </>
      )}
      <LegalLinks />
    </>
  );
}

function GuestSection() {
  const { isAvailable } = useAuth();
  const openDialog = useUiStore((s) => s.openDialog);
  return (
    <SettingsRow
      title="Saved in this browser only"
      description={
        isAvailable
          ? 'Clearing the browser’s data deletes your drafts. Sign in to keep them in an account and open them on every device.'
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

function LegalLinks() {
  const linkClass =
    'rounded-sm text-fg-muted underline hover:text-fg pointer-coarse:inline-flex pointer-coarse:h-10 pointer-coarse:items-center';
  return (
    <p className="flex gap-4 py-3 text-xs">
      <a href={LEGAL_PAGES.privacy} target="_blank" rel="noreferrer" className={linkClass}>
        Privacy
      </a>
      <a href={LEGAL_PAGES.terms} target="_blank" rel="noreferrer" className={linkClass}>
        Terms
      </a>
    </p>
  );
}
