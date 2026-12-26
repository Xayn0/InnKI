import { create } from 'zustand';
import type { StoredChatMessage } from '@/services/persistence/types';
import type { PendingProposal } from '../proposals/PendingProposal';
import type { ChangeState } from '../protocol';
import type { OtherNote } from '../run/runBridge';
import { noteQuestion, readNotedQuestion } from './questionNotes';
import {
  FIRST_THREAD_ID,
  mergeThreads,
  runningAnswer,
  toStoredThread,
  unansweredQuestion,
  type ThreadMessage,
} from './thread';

export interface AssistantSession {
  threadId: string;
  thread: ThreadMessage[];

  otherThreads: Readonly<Record<string, ThreadMessage[]>>;

  notes: Readonly<Record<string, readonly OtherNote[]>>;
  pending: PendingProposal[];

  decided: Readonly<Record<string, Exclude<ChangeState, 'pending'>>>;

  draft: string;
}

interface AssistantState {
  sessions: Record<string, AssistantSession>;
}

export const NO_MESSAGES: ThreadMessage[] = [];

const EMPTY_SESSION: AssistantSession = {
  threadId: FIRST_THREAD_ID,
  thread: NO_MESSAGES,
  otherThreads: {},
  notes: {},
  pending: [],
  decided: {},
  draft: '',
};

export const useAssistantStore = create<AssistantState>()(() => ({ sessions: {} }));

function sessionOf(state: AssistantState, documentId: string): AssistantSession {
  return state.sessions[documentId] ?? EMPTY_SESSION;
}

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
  noteQuestion(documentId, unansweredText(getSession(documentId)));
}

function unansweredText(session: AssistantSession): string {
  const questions = Object.values(allThreads(session)).map(unansweredQuestion);
  return [...questions, session.draft].filter(Boolean).join('\n\n');
}

export function dropSession(documentId: string): void {
  noteQuestion(documentId, '');
  useAssistantStore.setState(({ sessions }) => {
    const { [documentId]: _dropped, ...rest } = sessions;
    return { sessions: rest };
  });
}

export function isRunning(documentId: string): boolean {
  return runningAnswer(getSession(documentId).thread) !== null;
}

export function changeStateOf(documentId: string, changeId: string): ChangeState | undefined {
  const { pending, decided } = getSession(documentId);
  return pending.some(({ id }) => id === changeId) ? 'pending' : decided[changeId];
}

export function allThreads({
  threadId,
  thread,
  otherThreads,
}: AssistantSession): Record<string, ThreadMessage[]> {
  return { ...otherThreads, [threadId]: thread };
}

export function getMessages(documentId: string, threadId: string): ThreadMessage[] {
  return allThreads(getSession(documentId))[threadId] ?? NO_MESSAGES;
}

export function setMessages(documentId: string, threadId: string, thread: ThreadMessage[]): void {
  const session = getSession(documentId);
  if (session.threadId === threadId) updateSession(documentId, { thread });
  else {
    const otherThreads = { ...session.otherThreads, [threadId]: thread };
    updateSession(documentId, { otherThreads });
  }
}

export function hydrateThread(documentId: string, messages: StoredChatMessage[]): void {
  const session = getSession(documentId);
  const isKnown = documentId in useAssistantStore.getState().sessions;
  const draft = isKnown ? session.draft : readNotedQuestion(documentId);
  const threads = allThreads(session);
  const threadOf = (message: StoredChatMessage) => message.threadId ?? FIRST_THREAD_ID;
  for (const id of new Set(messages.map(threadOf))) {
    const saved = messages.filter((message) => threadOf(message) === id);
    threads[id] = mergeThreads(threads[id] ?? NO_MESSAGES, saved);
  }

  const latest = messages.reduce<StoredChatMessage | undefined>(
    (last, message) => (last && last.createdAt > message.createdAt ? last : message),
    undefined,
  );
  const isOneOpen = session.thread.length > 0;
  const openId = isOneOpen || !latest ? session.threadId : threadOf(latest);
  const { [openId]: thread = NO_MESSAGES, ...otherThreads } = threads;
  updateSession(documentId, { threadId: openId, thread, otherThreads, draft });
}

export function getThread(documentId: string): StoredChatMessage[] {
  return toStoredMessages(getSession(documentId));
}

function toStoredMessages(session: AssistantSession): StoredChatMessage[] {
  return Object.entries(allThreads(session)).flatMap(([threadId, thread]) =>
    toStoredThread(thread).map((message) =>
      threadId === FIRST_THREAD_ID ? message : { ...message, threadId },
    ),
  );
}

export function subscribeToThread(
  documentId: string,
  listener: (messages: StoredChatMessage[]) => void,
): () => void {
  return useAssistantStore.subscribe((state, previous) => {
    const session = sessionOf(state, documentId);
    const before = sessionOf(previous, documentId);
    if (session.thread === before.thread && session.otherThreads === before.otherThreads) return;
    const threads = allThreads(session);
    const threadsBefore = allThreads(before);
    const hasChanged = [...new Set([...Object.keys(threads), ...Object.keys(threadsBefore)])].some(
      (id) => {
        const thread = threads[id] ?? NO_MESSAGES;
        return thread !== (threadsBefore[id] ?? NO_MESSAGES) && !runningAnswer(thread);
      },
    );
    if (hasChanged) listener(toStoredMessages(session));
  });
}
