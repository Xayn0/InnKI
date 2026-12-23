import { Check, X } from 'lucide-react';
import { Button, IconButton } from '@/shared/ui';
import { acceptPending, rejectPending } from '../../run/pendingChanges';
import { useSession } from '../../state/assistantStore';

interface ProposalActionsProps {
  documentId: string;
  proposalId: string;
}

/** The accept / reject pill shown next to a pending proposal on the canvas. */
export function ProposalActions({ documentId, proposalId }: ProposalActionsProps) {
  const kind = useSession(
    documentId,
    ({ pending }) => pending.find(({ id }) => id === proposalId)?.kind,
  );
  if (!kind) return null;
  const isErase = kind === 'erase';
  const accept = () => acceptPending(documentId, proposalId);
  return (
    <div className="flex items-center gap-0.5 rounded-lg bg-surface-raised p-0.5 shadow-popover">
      {kind === 'mark' ? (
        // Marks sit between lines of handwriting, where there is little room.
        <IconButton size="sm" label="Accept" className="text-ai hover:text-ai" onClick={accept}>
          <Check />
        </IconButton>
      ) : (
        <Button size="sm" variant="ghost" className="text-ai pointer-coarse:px-3" onClick={accept}>
          <Check aria-hidden />
          {isErase ? 'Erase' : 'Accept'}
        </Button>
      )}
      <IconButton
        size="sm"
        label={isErase ? 'Keep it' : 'Reject'}
        onClick={() => rejectPending(documentId, proposalId)}
      >
        <X />
      </IconButton>
    </div>
  );
}
