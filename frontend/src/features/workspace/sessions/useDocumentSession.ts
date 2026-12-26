import { useEffect } from 'react';
import { useShallow } from 'zustand/shallow';
import type { DocumentSession } from './DocumentSession';
import { openSession, useSessionStore } from './sessionStore';

type SessionView =
  | { status: 'loading' }
  | { status: 'failed'; error: unknown }
  | { status: 'ready'; session: DocumentSession };

const LOADING: SessionView = { status: 'loading' };

export function useDocumentSession(documentId: string): SessionView {
  const view = useSessionStore(
    useShallow(({ entries }) => {
      const entry = entries[documentId];
      if (entry?.status !== 'ready') return entry;
      return { status: entry.status, session: entry.session };
    }),
  );
  const isMissing = view === undefined;

  useEffect(() => {
    if (isMissing) openSession(documentId);
  }, [documentId, isMissing]);

  return view ?? LOADING;
}
