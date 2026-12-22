/**
 * Offers to move the documents of guest mode into the account, once after sign-in. Mount it once
 * in the app shell; it renders nothing unless there is something to import.
 */
import { useEffect, useState } from 'react';
import { listDocumentsOnDevice } from '@/services/persistence';
import { Button, Dialog, DialogClose, DialogContent, DialogFooter } from '@/shared/ui';
import { declineImports, getDeclinedImports } from '../lib/declinedImports';
import { countDocuments, runImport } from '../lib/runImport';
import { useAuth } from '../useAuth';

export function ImportOffer() {
  const { user } = useAuth();
  // The key discards an open offer when another user signs in.
  return user && <ImportOfferDialog key={user.id} userId={user.id} />;
}

function ImportOfferDialog({ userId }: { userId: string }) {
  const [documentIds, setDocumentIds] = useState<string[]>([]);

  useEffect(() => {
    let isCurrent = true;
    const findDocuments = async () => {
      const declined = getDeclinedImports(userId);
      const ids = (await listDocumentsOnDevice()).map((document) => document.id);
      if (isCurrent) setDocumentIds(ids.filter((id) => !declined.has(id)));
    };
    // Browsers can block IndexedDB, for example in private windows. Then there are no documents.
    findDocuments().catch(() => {});
    return () => {
      isCurrent = false;
    };
  }, [userId]);

  const accept = () => {
    setDocumentIds([]);
    void runImport();
  };
  const decline = () => {
    declineImports(userId, documentIds);
    setDocumentIds([]);
  };

  if (documentIds.length === 0) return null;
  return (
    <Dialog open onOpenChange={decline}>
      <DialogContent
        size="sm"
        title={`Move ${countDocuments(documentIds.length)} to your account?`}
        description="You created them on this device before signing in. In your account they open on all your devices. Otherwise they stay here, and you find them again when you sign out."
      >
        <DialogFooter>
          <DialogClose asChild>
            <Button>Keep on this device</Button>
          </DialogClose>
          <Button variant="primary" onClick={accept}>
            Move to account
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
