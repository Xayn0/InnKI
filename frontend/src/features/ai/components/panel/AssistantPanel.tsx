import { useAssistantShortcuts, useLoadAssistantAccount } from '../../hooks/assistantHooks';
import { Composer } from '../composer/Composer';
import { AssistantSettingsDialog } from '../settings/AssistantSettingsDialog';
import { Thread } from '../thread/Thread';
import { PanelHeader } from './PanelHeader';
import { PendingBar } from './PendingBar';

export interface AssistantPanelProps {
  documentId: string | null;
  documentTitle: string;

  isPdf: boolean;

  onShowCanvas?: () => void;
}

export function AssistantPanel({
  documentId,
  documentTitle,
  isPdf,
  onShowCanvas,
}: AssistantPanelProps) {
  const shortcutsRef = useAssistantShortcuts(documentId);
  useLoadAssistantAccount();

  return (
    <section
      ref={shortcutsRef}
      aria-label="Assistant"
      className="flex h-full min-h-0 flex-col bg-surface text-fg"
    >
      <PanelHeader documentId={documentId} />
      {documentId === null ? (
        <p className="m-auto max-w-64 p-6 text-center text-sm text-pretty text-fg-muted">
          Open a draft or a PDF, and ask about what is on it.
        </p>
      ) : (
        <>
          <Thread
            key={documentId}
            documentId={documentId}
            documentTitle={documentTitle}
            isPdf={isPdf}
          />
          <div className="shrink-0 pt-2">
            <PendingBar documentId={documentId} onShowCanvas={onShowCanvas} />
            <Composer documentId={documentId} documentTitle={documentTitle} isPdf={isPdf} />
          </div>
        </>
      )}
      <AssistantSettingsDialog />
    </section>
  );
}
