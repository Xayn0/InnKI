import { Check, X } from 'lucide-react';
import { Button, IconButton } from '@/shared/ui';
import { acceptPending, rejectPending } from '../../run/pendingChanges';
import { selectSession, useAssistantStore } from '../../state/assistantStore';

interface ProposalActionsProps {
  documentId: string;
  proposalId: string;
}

/** The accept / reject pill shown next to a pending proposal on the canvas. */
export function ProposalActions({ documentId, proposalId }: ProposalActionsProps) {
  const kind = useAssistantStore(
    (state) => selectSession(documentId)(state).pending.find(({ id }) => id === proposalId)?.kind,
  );
  if (!kind) return null;
  const isErase = kind === 'erase';
  return (
    <div className="flex items-center gap-0.5 rounded-lg bg-surface-raised p-0.5 shadow-popover">
      <Button
        size="sm"
        variant="ghost"
        className="text-ai pointer-coarse:px-3"
        onClick={() => acceptPending(documentId, proposalId)}
      >
        <Check aria-hidden />
        {isErase ? 'Erase' : 'Accept'}
      </Button>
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
