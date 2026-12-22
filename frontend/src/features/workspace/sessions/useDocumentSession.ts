import { useEffect } from 'react';
import type { DocumentSession } from './DocumentSession';
import { openSession, useSessionStore } from './sessionStore';

type SessionView =
  | { status: 'loading' }
  | { status: 'failed'; error: unknown }
  | { status: 'ready'; session: DocumentSession };

const LOADING: SessionView = { status: 'loading' };

/** The session of a document, loading it if needed. It ends when the document's tabs are closed. */
export function useDocumentSession(documentId: string): SessionView {
  const entry = useSessionStore((s) => s.entries[documentId]);
  const isMissing = entry === undefined;

  useEffect(() => {
    if (isMissing) openSession(documentId);
  }, [documentId, isMissing]);

  return entry ?? LOADING;
}
