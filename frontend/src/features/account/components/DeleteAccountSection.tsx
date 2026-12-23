import { useState } from 'react';
import type { AuthUser } from '@/features/auth';
import { Button, SettingsRow } from '@/shared/ui';
import { DeleteAccountDialog } from './DeleteAccountDialog';

interface DeleteAccountSectionProps {
  user: AuthUser;
  saveDocuments: () => Promise<unknown>;
}

export function DeleteAccountSection({ user, saveDocuments }: DeleteAccountSectionProps) {
  const [isAsking, setIsAsking] = useState(false);
  return (
    <SettingsRow
      title="Delete account"
      description="Deletes your account and everything in it, for good."
    >
      <Button className="text-danger" onClick={() => setIsAsking(true)}>
        Delete account…
      </Button>
      {isAsking && (
        <DeleteAccountDialog
          user={user}
          saveDocuments={saveDocuments}
          onClose={() => setIsAsking(false)}
        />
      )}
    </SettingsRow>
  );
}
