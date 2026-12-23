import { Check, Eye, X } from 'lucide-react';
import { Button, IconButton } from '@/shared/ui';
import type { PendingProposal } from '../../proposals/PendingProposal';
import { acceptPending, rejectPending, toggleOriginal } from '../../run/pendingChanges';
import { useSession } from '../../state/assistantStore';

interface ProposalActionsProps {
  documentId: string;
  proposalId: string;
}

const DEFAULT_LABELS = { accept: 'Accept', reject: 'Reject' };
/** What takes something away from the user says so. */
const LABELS: Partial<Record<PendingProposal['kind'], typeof DEFAULT_LABELS>> = {
  erase: { accept: 'Erase', reject: 'Keep it' },
  replace: { accept: 'Replace', reject: 'Keep the original' },
  move: { accept: 'Move', reject: 'Keep it here' },
};

/** The accept / reject pill shown next to a pending proposal on the canvas. */
export function ProposalActions({ documentId, proposalId }: ProposalActionsProps) {
  const proposal = useSession(documentId, ({ pending }) =>
    pending.find(({ id }) => id === proposalId),
  );
  if (!proposal) return null;
  const { kind } = proposal;
  const { accept: acceptLabel, reject: rejectLabel } = LABELS[kind] ?? DEFAULT_LABELS;
  const accept = () => void acceptPending(documentId, proposalId);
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
          {acceptLabel}
        </Button>
      )}
      {kind === 'replace' && (
        <IconButton
          size="sm"
          label="Show the original"
          active={proposal.showsOriginal}
          onClick={() => toggleOriginal(documentId, proposalId)}
        >
          <Eye />
        </IconButton>
      )}
      <IconButton
        size="sm"
        label={rejectLabel}
        onClick={() => rejectPending(documentId, proposalId)}
      >
        <X />
      </IconButton>
    </div>
  );
}
