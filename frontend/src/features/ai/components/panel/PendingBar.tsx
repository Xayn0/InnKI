import { useState } from 'react';
import { Locate } from 'lucide-react';
import { Button, IconButton, Tooltip } from '@/shared/ui';
import { isDocument } from '../../proposals/PendingProposal';
import { acceptPending, rejectPending, revealPending } from '../../run/pendingChanges';
import { useSession } from '../../state/assistantStore';

interface PendingBarProps {
  documentId: string;
  onShowCanvas?: () => void;
}

/** Narrower than usual, so that all controls fit in one row on a phone. */
const TOUCH_WIDTH = 'pointer-coarse:px-3';

/**
 * Decides about all pending changes at once, like the review bar of a coding agent. New documents are
 * decided on their cards in the thread, so on their own they do not need it.
 */
export function PendingBar({ documentId, onShowCanvas }: PendingBarProps) {
  const pending = useSession(documentId, (session) => session.pending);
  const [shownIndex, setShownIndex] = useState(0);
  const onCanvas = pending.filter((proposal) => !isDocument(proposal));
  if (onCanvas.length === 0) return null;

  // Each tap goes on to the next change, starting over after the last one.
  const showNext = () => {
    const index = shownIndex % onCanvas.length;
    const proposal = onCanvas[index];
    if (proposal) revealPending(documentId, proposal.id);
    setShownIndex(index + 1);
    onShowCanvas?.();
  };

  return (
    <div className="mx-3 mb-2 flex flex-wrap items-center gap-1.5 rounded-lg border border-ai-border bg-ai-soft p-1.5">
      <p role="status" className="mr-auto pl-1.5 text-sm">
        {pending.length === 1 ? '1 change' : `${pending.length} changes`}
      </p>
      <IconButton label="Show on canvas" size="sm" onClick={showNext}>
        <Locate />
      </IconButton>
      <Button
        size="sm"
        variant="ghost"
        className={TOUCH_WIDTH}
        onClick={() => rejectPending(documentId)}
      >
        Reject{pending.length > 1 && ' all'}
      </Button>
      <Tooltip content="Put on the canvas" shortcut="Mod+Enter" side="top">
        <Button
          size="sm"
          variant="ai"
          className={TOUCH_WIDTH}
          onClick={() => void acceptPending(documentId)}
        >
          Accept{pending.length > 1 && ' all'}
        </Button>
      </Tooltip>
    </div>
  );
}
