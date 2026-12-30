import { useCallback, useState, useSyncExternalStore, type ReactNode } from 'react';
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
  isWorthMoving: (content: DocumentContent) => boolean;

  next?: ReactNode;
}

export function ImportOffer(props: ImportOfferProps) {
  const { user } = useAuth();

  const isBusy = useAuthReturnStore((s) => s.followUp !== null);

  return user && !isBusy && <ImportOfferDialog key={user.id} userId={user.id} {...props} />;
}

function createImportScanner() {
  let documentIds: string[] | null = null;
  let generation = 0;
  const listeners = new Set<() => void>();

  const notify = () => {
    listeners.forEach((listener) => listener());
  };

  return {
    getSnapshot: () => documentIds,
    subscribe: (userId: string, isWorthMoving: ImportOfferProps['isWorthMoving']) => {
      return (listener: () => void) => {
        listeners.add(listener);
        generation += 1;
        const current = generation;
        const findDocuments = async () => {
          const declined = getDeclinedImports(userId);
          const found: string[] = [];
          for (const { id } of await listDocumentsOnDevice()) {
            if (!declined.has(id) && isWorthMoving(await loadDocumentOnDevice(id))) found.push(id);
          }
          if (current === generation) {
            documentIds = found;
            notify();
          }
        };
        findDocuments().catch(() => {
          if (current === generation) {
            documentIds = [];
            notify();
          }
        });
        return () => {
          listeners.delete(listener);
          generation += 1;
        };
      };
    },
    clear: () => {
      generation += 1;
      documentIds = [];
      notify();
    },
  };
}

function ImportOfferDialog({ userId, isWorthMoving, next }: ImportOfferProps & { userId: string }) {
  const [scanner] = useState(createImportScanner);
  const subscribe = useCallback(
    (onChange: () => void) => scanner.subscribe(userId, isWorthMoving)(onChange),
    [scanner, userId, isWorthMoving],
  );
  const documentIds = useSyncExternalStore(subscribe, scanner.getSnapshot);

  if (documentIds === null) return null;
  if (documentIds.length === 0) return next;

  const accept = () => {
    scanner.clear();
    void runImport(documentIds);
  };
  const decline = () => {
    declineImports(userId, documentIds);
    scanner.clear();
  };

  return (
    <Dialog open onOpenChange={decline}>
      <DialogContent
        size="sm"
        title={`Move ${countDocuments(documentIds.length)} to your account?`}
        description="They are saved on this device. In your account they open on all your devices. Otherwise they stay here, and you find them again when you sign out."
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
