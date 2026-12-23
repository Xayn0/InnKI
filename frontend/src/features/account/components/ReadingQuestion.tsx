import { useState } from 'react';
import { useAuth, type AuthUser } from '@/features/auth';
import { LEGAL_PAGES } from '@/shared/lib/legalPages';
import { Button, Dialog, DialogContent, toast } from '@/shared/ui';
import { READING_TEXT } from '../lib/readingText';
import { saveReadingPermission, useReadingPermission } from '../state/readingPermissionStore';

/**
 * Asks once after the first sign-in whether the developer may read the user's notes. It renders nothing
 * when the user has answered. Neither answer is suggested, and closing the question counts as no.
 */
export function ReadingQuestion() {
  const { user } = useAuth();
  const permission = useReadingPermission();
  const isUnanswered = permission.status === 'ready' && permission.value === null;
  return user && isUnanswered && <ReadingDialog key={user.id} user={user} />;
}

function ReadingDialog({ user }: { user: AuthUser }) {
  const [isClosed, setIsClosed] = useState(false);
  const [saving, setSaving] = useState<'yes' | 'no' | null>(null);

  const answer = async (choice: 'yes' | 'no') => {
    setSaving(choice);
    if (await saveReadingPermission(user.id, choice === 'yes')) return;
    setSaving(null);
    toast.error('Your answer could not be saved', { description: 'Try again in a moment.' });
  };
  const close = () => {
    setIsClosed(true);
    // An answer that is on its way counts. Without a connection, the question comes back next time.
    if (saving === null) void saveReadingPermission(user.id, false);
  };

  if (isClosed) return null;
  return (
    <Dialog open onOpenChange={close}>
      <DialogContent
        size="sm"
        title="May the developer read your notes?"
        description={READING_TEXT.map((paragraph) => (
          <span key={paragraph} className="mt-2 block">
            {paragraph}
          </span>
        ))}
        onOpenAutoFocus={(event) => {
          // Neither button is preselected, so that Enter cannot answer by accident.
          event.preventDefault();
          (event.currentTarget as HTMLElement).focus();
        }}
      >
        <div className="grid grid-cols-2 gap-2">
          <Button
            loading={saving === 'no'}
            disabled={saving !== null}
            onClick={() => void answer('no')}
          >
            No
          </Button>
          <Button
            loading={saving === 'yes'}
            disabled={saving !== null}
            onClick={() => void answer('yes')}
          >
            Yes
          </Button>
        </div>
        <p className="mt-4 text-center text-xs text-pretty text-fg-muted">
          Closing this counts as no. More is on the{' '}
          <a href={LEGAL_PAGES.privacy} target="_blank" rel="noreferrer" className="underline">
            privacy page
          </a>
          .
        </p>
      </DialogContent>
    </Dialog>
  );
}
