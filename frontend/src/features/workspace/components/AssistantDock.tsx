import { AssistantPanel } from '@/features/ai';
import { selectFocusedDocumentId, useEditorStore } from '../state/editorStore';
import { useLibraryStore } from '../state/libraryStore';
import { uncoverCanvas } from '../state/panelStore';

/** The assistant panel, working on whichever document the user worked on last. */
export function AssistantDock() {
  const documentId = useEditorStore(selectFocusedDocumentId);
  const document = useLibraryStore((s) => s.documents.find(({ id }) => id === documentId));

  return (
    <div className="h-full bg-surface pt-[env(safe-area-inset-top)]">
      <AssistantPanel
        documentId={document?.id ?? null}
        documentTitle={document?.title ?? ''}
        isPdf={document?.kind === 'pdf'}
        onShowCanvas={uncoverCanvas}
      />
    </div>
  );
}
