/** Shows one document: its canvas, together with the AI controls that appear on it. */
import { useCallback, useState } from 'react';
import { InlineAskPopover, ProposalActions } from '@/features/ai';
import { CanvasView, type Camera } from '@/features/canvas';
import { Button, EmptyState, Spinner } from '@/shared/ui';
import { errorMessage } from '../../lib/errorMessage';
import type { DocumentSession } from '../../sessions/DocumentSession';
import { openSession } from '../../sessions/sessionStore';
import { useDocumentSession } from '../../sessions/useDocumentSession';
import { useLibraryStore } from '../../state/libraryStore';
import { ExampleNotice } from './ExampleNotice';

export function EditorPane({ documentId }: { documentId: string }) {
  const entry = useDocumentSession(documentId);

  switch (entry.status) {
    case 'loading':
      return <LoadingDocument />;
    case 'failed':
      return (
        <EmptyState
          className="h-full justify-center"
          title="This document could not be opened"
          description={errorMessage(entry.error, 'Something went wrong while loading it.')}
        >
          <Button onClick={() => openSession(documentId)}>Try again</Button>
        </EmptyState>
      );
    case 'ready':
      return <DocumentCanvas session={entry.session} />;
  }
}

function DocumentCanvas({ session }: { session: DocumentSession }) {
  const { documentId, scene } = session;
  const title = useLibraryStore((s) => s.documents.find(({ id }) => id === documentId)?.title);
  const [askAnchor, setAskAnchor] = useState<DOMRect | null>(null);
  const saveCamera = useCallback((camera: Camera) => session.setCamera(camera), [session]);
  const closeAsk = useCallback(() => setAskAnchor(null), []);
  const renderPreviewActions = useCallback(
    (proposalId: string) => <ProposalActions documentId={documentId} proposalId={proposalId} />,
    [documentId],
  );

  return (
    <>
      <CanvasView
        documentId={documentId}
        store={scene}
        initialCamera={session.getCamera()}
        onCameraChange={saveCamera}
        renderPreviewActions={renderPreviewActions}
        onAskAboutSelection={setAskAnchor}
      />
      {askAnchor && (
        <InlineAskPopover
          documentId={documentId}
          documentTitle={title}
          anchor={askAnchor}
          onClose={closeAsk}
        />
      )}
      <ExampleNotice session={session} />
    </>
  );
}

/** Local documents load within a frame or two, so the spinner waits before it shows. */
function LoadingDocument() {
  return (
    <div className="flex h-full items-center justify-center text-fg-muted opacity-100 transition-opacity delay-300 duration-200 starting:opacity-0">
      <Spinner label="Opening document" />
    </div>
  );
}
