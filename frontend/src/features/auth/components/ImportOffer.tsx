/**
 * Offers to move the documents of guest mode into the account, once after sign-in. Mount it once
 * in the app shell; it shows nothing of its own unless there is something to import.
 */
import { useEffect, useState, type ReactNode } from 'react';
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
  /** Shown when there is nothing to decide here, or not any more, so that dialogs do not pile up. */
  next?: ReactNode;
}

export function ImportOffer(props: ImportOfferProps) {
  const { user } = useAuth();
  // One dialog at a time: after a reset link, the new password comes first.
  const isBusy = useAuthReturnStore((s) => s.followUp !== null);
  // The key discards an open offer when another user signs in.
  return user && !isBusy && <ImportOfferDialog key={user.id} userId={user.id} {...props} />;
}

function ImportOfferDialog({ userId, isWorthMoving, next }: ImportOfferProps & { userId: string }) {
  /** Null until the search is over. */
  const [documentIds, setDocumentIds] = useState<string[] | null>(null);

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
    findDocuments().catch(() => {
      if (isCurrent) setDocumentIds([]);
    });
    return () => {
      isCurrent = false;
    };
  }, [userId, isWorthMoving]);

  if (documentIds === null) return null;
  if (documentIds.length === 0) return next;

  const accept = () => {
    setDocumentIds([]);
    void runImport(documentIds);
  };
  const decline = () => {
    declineImports(userId, documentIds);
    setDocumentIds([]);
  };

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
