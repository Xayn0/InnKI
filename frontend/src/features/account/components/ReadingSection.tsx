import { useState } from 'react';
import type { AuthUser } from '@/features/auth';
import { SettingsRow, Switch, toast } from '@/shared/ui';
import { READING_TEXT } from '../lib/readingText';
import { saveReadingPermission, useReadingPermission } from '../state/readingPermissionStore';

const TITLE = 'The developer may read my notes';

/** The answer to ReadingQuestion, which can be changed here at any time. */
export function ReadingSection({ user }: { user: AuthUser }) {
  const permission = useReadingPermission();
  const [isSaving, setIsSaving] = useState(false);

  const change = async (isGranted: boolean) => {
    setIsSaving(true);
    const isSaved = await saveReadingPermission(user.id, isGranted);
    setIsSaving(false);
    if (!isSaved) {
      toast.error('Your answer could not be saved', { description: 'Try again in a moment.' });
    }
  };

  if (permission.status === 'failed') {
    return (
      <SettingsRow
        title={TITLE}
        description="Your answer could not be loaded. Check your connection and open the settings again."
      />
    );
  }
  return (
    <SettingsRow title={TITLE} description={READING_TEXT.join(' ')}>
      <Switch
        aria-label={TITLE}
        checked={permission.status === 'ready' && permission.value?.isGranted === true}
        disabled={permission.status !== 'ready' || isSaving}
        onCheckedChange={(isGranted) => void change(isGranted)}
      />
    </SettingsRow>
  );
}
