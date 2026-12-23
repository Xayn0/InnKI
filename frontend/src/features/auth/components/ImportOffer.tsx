/**
 * Offers to move the documents of guest mode into the account, once after sign-in. Mount it once
 * in the app shell; it renders nothing unless there is something to import.
 */
import { useEffect, useState } from 'react';
import {
  listDocumentsOnDevice,
  loadDocumentOnDevice,
  type DocumentContent,
} from '@/services/persistence';
import { Button, Dialog, DialogClose, DialogContent, DialogFooter } from '@/shared/ui';
import { declineImports, getDeclinedImports } from '../lib/declinedImports';
import { countDocuments, runImport } from '../lib/runImport';
import { useAuthReturnStore } from '../state/authReturnStore';
import { useAuth } from '../useAuth';

interface ImportOfferProps {
  /** Whether a document holds anything of the user's own. Must not change between renders. */
  isWorthMoving: (content: DocumentContent) => boolean;
}

export function ImportOffer(props: ImportOfferProps) {
  const { user } = useAuth();
  // One dialog at a time: after a reset link, the new password comes first.
  const isBusy = useAuthReturnStore((s) => s.followUp !== null);
  // The key discards an open offer when another user signs in.
  return user && !isBusy && <ImportOfferDialog key={user.id} userId={user.id} {...props} />;
}

function ImportOfferDialog({ userId, isWorthMoving }: ImportOfferProps & { userId: string }) {
  const [documentIds, setDocumentIds] = useState<string[]>([]);

  useEffect(() => {
    let isCurrent = true;
    const findDocuments = async () => {
      const declined = getDeclinedImports(userId);
      const found: string[] = [];
      for (const { id } of await listDocumentsOnDevice()) {
        if (!declined.has(id) && isWorthMoving(await loadDocumentOnDevice(id))) found.push(id);
      }
      if (isCurrent) setDocumentIds(found);
    };
    // Browsers can block IndexedDB, for example in private windows. Then there are no documents.
    findDocuments().catch(() => {});
    return () => {
      isCurrent = false;
    };
  }, [userId, isWorthMoving]);

  const accept = () => {
    setDocumentIds([]);
    void runImport(documentIds);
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
