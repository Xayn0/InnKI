import { useCallback, useEffect, useRef } from 'react';
import { AssistantPanel, useAssistantStatus } from '@/features/ai';
import { selectFocusedDocumentId, useEditorStore } from '../state/editorStore';
import { useLibraryStore } from '../state/libraryStore';
import { isPhoneScreen, usePanelStore } from '../state/panelStore';

/** The assistant panel, working on whichever document the user worked on last. */
export function AssistantDock() {
  const documentId = useEditorStore(selectFocusedDocumentId);
  const title = useLibraryStore((s) => s.documents.find(({ id }) => id === documentId)?.title);
  const setPanelOpen = usePanelStore((s) => s.setPanelOpen);
  const uncoverCanvas = useCallback(() => {
    if (isPhoneScreen()) setPanelOpen('assistant', false);
  }, [setPanelOpen]);
  useCallOnNewChange(documentId ?? '', uncoverCanvas);

  return (
    <div className="h-full bg-surface pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
      <AssistantPanel
        documentId={title === undefined ? null : documentId}
        documentTitle={title ?? ''}
        onClose={() => setPanelOpen('assistant', false)}
        onShowCanvas={uncoverCanvas}
      />
    </div>
  );
}

/** Calls `onNewChange` when the assistant has put another change on the canvas. */
function useCallOnNewChange(documentId: string, onNewChange: () => void): void {
  const { pendingCount } = useAssistantStatus(documentId);
  const previousCount = useRef(pendingCount);
  useEffect(() => {
    if (pendingCount > previousCount.current) onNewChange();
    previousCount.current = pendingCount;
  }, [pendingCount, onNewChange]);
}
