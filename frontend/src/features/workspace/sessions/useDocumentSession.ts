import { useCallback, useSyncExternalStore } from 'react';
import type { DocumentSession } from './DocumentSession';
import { openSession, useSessionStore, type SessionEntry } from './sessionStore';

type SessionView =
  | { status: 'loading' }
  | { status: 'failed'; error: unknown }
  | { status: 'ready'; session: DocumentSession };

const LOADING: SessionView = { status: 'loading' };
const READY_VIEWS = new WeakMap<DocumentSession, Extract<SessionView, { status: 'ready' }>>();

function viewOf(entry: SessionEntry | undefined): SessionView {
  if (!entry) return LOADING;
  if (entry.status !== 'ready') return entry;
  let view = READY_VIEWS.get(entry.session);
  if (!view) {
    view = { status: 'ready', session: entry.session };
    READY_VIEWS.set(entry.session, view);
  }
  return view;
}

export function useDocumentSession(documentId: string): SessionView {
  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      const stop = useSessionStore.subscribe(onStoreChange);
      if (useSessionStore.getState().entries[documentId] === undefined) {
        openSession(documentId);
      }
      return stop;
    },
    [documentId],
  );
  const getSnapshot = useCallback(
    () => viewOf(useSessionStore.getState().entries[documentId]),
    [documentId],
  );
  return useSyncExternalStore(subscribe, getSnapshot, () => LOADING);
}
