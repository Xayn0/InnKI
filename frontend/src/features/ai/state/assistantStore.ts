/**
 * What the assistant knows per document: the thread and the changes waiting for a decision. It is
 * independent of open tabs, so a run continues while the user looks at another document.
 */
import { create } from 'zustand';
import type { StoredChatMessage } from '@/services/persistence/types';
import type { PendingProposal } from '../proposals/PendingProposal';
import { mergeThreads, runningAnswer, toStoredThread, type ThreadMessage } from './thread';

export interface AssistantSession {
  thread: ThreadMessage[];
  pending: PendingProposal[];
  /** Text typed into the panel but not sent yet. */
  draft: string;
}

interface AssistantState {
  sessions: Record<string, AssistantSession>;
}

/** Shared by all documents without a session, so that selectors get a stable value. */
const EMPTY_SESSION: AssistantSession = { thread: [], pending: [], draft: '' };

export const useAssistantStore = create<AssistantState>()(() => ({ sessions: {} }));

function sessionOf(state: AssistantState, documentId: string): AssistantSession {
  return state.sessions[documentId] ?? EMPTY_SESSION;
}

/**
 * A part of a document's session. Select no more than what is shown: the thread changes with every
 * word of a running answer.
 */
export function useSession<T>(documentId: string, select: (session: AssistantSession) => T): T {
  return useAssistantStore((state) => select(sessionOf(state, documentId)));
}

export function useIsRunning(documentId: string): boolean {
  return useSession(documentId, ({ thread }) => runningAnswer(thread) !== null);
}

export function getSession(documentId: string): AssistantSession {
  return sessionOf(useAssistantStore.getState(), documentId);
}

export function updateSession(documentId: string, patch: Partial<AssistantSession>): void {
  useAssistantStore.setState(({ sessions }) => ({
    sessions: {
      ...sessions,
      [documentId]: { ...(sessions[documentId] ?? EMPTY_SESSION), ...patch },
    },
  }));
}

export function dropSession(documentId: string): void {
  useAssistantStore.setState(({ sessions }) => {
    const { [documentId]: _dropped, ...rest } = sessions;
    return { sessions: rest };
  });
}

export function isRunning(documentId: string): boolean {
  return runningAnswer(getSession(documentId).thread) !== null;
}

/* ------------------------- Thread persistence, used by document sessions ----------------------- */

/** Loads a document's saved thread into the assistant. */
export function hydrateThread(documentId: string, messages: StoredChatMessage[]): void {
  updateSession(documentId, { thread: mergeThreads(getSession(documentId).thread, messages) });
}

/** The thread as it should be saved with the document. */
export function getThread(documentId: string): StoredChatMessage[] {
  return toStoredThread(getSession(documentId).thread);
}

/** Notified when the saved form of the thread changes, not for every word of a running answer. */
export function subscribeToThread(
  documentId: string,
  listener: (messages: StoredChatMessage[]) => void,
): () => void {
  return useAssistantStore.subscribe((state, previous) => {
    const { thread } = sessionOf(state, documentId);
    const isUnchanged = thread === sessionOf(previous, documentId).thread;
    if (!isUnchanged && !runningAnswer(thread)) listener(toStoredThread(thread));
  });
}
