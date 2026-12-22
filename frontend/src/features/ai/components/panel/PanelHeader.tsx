import { Settings2, SquarePen, X } from 'lucide-react';
import { IconButton } from '@/shared/ui';
import { startNewThread } from '../../run/runAssistant';
import { selectSession, useAssistantStore } from '../../state/assistantStore';
import { openAssistantSettings } from '../../state/settingsDialogStore';

interface PanelHeaderProps {
  documentId: string | null;
  onClose?: () => void;
}

export function PanelHeader({ documentId, onClose }: PanelHeaderProps) {
  const hasThread = useAssistantStore(
    (state) => documentId !== null && selectSession(documentId)(state).thread.length > 0,
  );
  return (
    <header className="flex h-10 shrink-0 items-center gap-0.5 border-b border-border pr-1.5 pl-3 pointer-coarse:h-12">
      <h2 className="mr-auto text-sm font-medium">Assistant</h2>
      {documentId !== null && hasThread && (
        <IconButton label="New conversation" size="sm" onClick={() => startNewThread(documentId)}>
          <SquarePen />
        </IconButton>
      )}
      <IconButton label="Assistant settings" size="sm" onClick={openAssistantSettings}>
        <Settings2 />
      </IconButton>
      {onClose && (
        <IconButton label="Close assistant" size="sm" onClick={onClose}>
          <X />
        </IconButton>
      )}
    </header>
  );
}
