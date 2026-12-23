import { useState } from 'react';
import { Locate } from 'lucide-react';
import { Button, IconButton, Tooltip } from '@/shared/ui';
import { acceptPending, rejectPending, revealPending } from '../../run/pendingChanges';
import { selectSession, useAssistantStore } from '../../state/assistantStore';

interface PendingBarProps {
  documentId: string;
  onShowCanvas?: () => void;
}

/** Decides about all pending changes at once, like the review bar of a coding agent. */
export function PendingBar({ documentId, onShowCanvas }: PendingBarProps) {
  const pending = useAssistantStore((state) => selectSession(documentId)(state).pending);
  const [shownIndex, setShownIndex] = useState(0);
  if (pending.length === 0) return null;

  // Each tap goes on to the next change, starting over after the last one.
  const showNext = () => {
    const index = shownIndex % pending.length;
    const proposal = pending[index];
    if (proposal) revealPending(documentId, proposal.id);
    setShownIndex(index + 1);
    onShowCanvas?.();
  };

  return (
    <div className="mx-3 mb-2 flex shrink-0 flex-wrap items-center gap-1.5 rounded-lg border border-ai-border bg-ai-soft p-1.5">
      <p role="status" className="mr-auto pl-1.5 text-sm">
        {pending.length === 1 ? '1 change' : `${pending.length} changes`}
      </p>
      <IconButton label="Show on canvas" size="sm" onClick={showNext}>
        <Locate />
      </IconButton>
      <Button size="sm" variant="ghost" onClick={() => rejectPending(documentId)}>
        Reject{pending.length > 1 && ' all'}
      </Button>
      <Tooltip content="Put on the canvas" shortcut="Mod+Enter" side="top">
        <Button
          size="sm"
          className="border-transparent bg-ai text-ai-fg hover:bg-ai hover:opacity-90 active:bg-ai"
          onClick={() => acceptPending(documentId)}
        >
          Accept{pending.length > 1 && ' all'}
        </Button>
      </Tooltip>
    </div>
  );
}
