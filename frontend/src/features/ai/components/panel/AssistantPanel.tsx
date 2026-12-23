/**
 * The assistant's side panel: conversation, pending changes and the box to ask in. It fills its
 * container. Results belong on the canvas, so the panel itself stays quiet.
 */
import { useAssistantShortcuts } from '../../hooks/useAssistantShortcuts';
import { useLoadAssistantAccount } from '../../hooks/useAssistantAccount';
import { Composer } from '../composer/Composer';
import { AssistantSettingsDialog } from '../settings/AssistantSettingsDialog';
import { Thread } from '../thread/Thread';
import { PanelHeader } from './PanelHeader';
import { PendingBar } from './PendingBar';

export interface AssistantPanelProps {
  /** The document the assistant works on (the focused editor's document), or null if none. */
  documentId: string | null;
  documentTitle: string;
  /** The document is a PDF, so that questions are about its pages. */
  isPdf: boolean;
  /** The user wants to look at a change on the canvas, which the panel may be covering. */
  onShowCanvas?: () => void;
}

export function AssistantPanel({
  documentId,
  documentTitle,
  isPdf,
  onShowCanvas,
}: AssistantPanelProps) {
  useAssistantShortcuts(documentId);
  useLoadAssistantAccount();

  return (
    <section aria-label="Assistant" className="flex h-full min-h-0 flex-col bg-surface text-fg">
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
