import { useMemo } from 'react';
import { nanoid } from 'nanoid';
import { truncate } from '@/shared/lib/truncate';
import { stopRun } from '../run/runBridge';
import {
  allThreads,
  getSession,
  NO_MESSAGES,
  updateSession,
  useSession,
  type AssistantSession,
} from './assistantStore';
import { runningAnswer, type ThreadMessage } from './thread';

export interface ThreadSummary {
  id: string;

  title: string;

  updatedAt: string;
  isRunning: boolean;
}

export interface DocumentThreads {
  threads: ThreadSummary[];

  activeId: string | null;
}

const MAX_TITLE_LENGTH = 80;

export function useThreads(documentId: string): DocumentThreads {
  const summary = useSession(documentId, (session) => JSON.stringify(summarize(session)));
  return useMemo(() => JSON.parse(summary) as DocumentThreads, [summary]);
}

export function openThread(documentId: string, threadId: string): void {
  const session = getSession(documentId);
  if (session.threadId === threadId) return;
  const threads = allThreads(session);

  if (session.thread.length === 0) delete threads[session.threadId];
  const { [threadId]: thread = NO_MESSAGES, ...otherThreads } = threads;
  updateSession(documentId, { threadId, thread, otherThreads });
}

export function deleteThread(documentId: string, threadId: string): void {
  stopRun(documentId, threadId);
  if (getSession(documentId).threadId === threadId) openThread(documentId, nanoid());
  const { [threadId]: _deleted, ...otherThreads } = getSession(documentId).otherThreads;
  updateSession(documentId, { otherThreads });
}

export function summarize(session: AssistantSession): DocumentThreads {
  const threads = Object.entries(allThreads(session))
    .flatMap(([id, messages]) => summarizeThread(id, messages) ?? [])
    .toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return { threads, activeId: session.threadId };
}

function summarizeThread(id: string, messages: readonly ThreadMessage[]): ThreadSummary | null {
  const last = messages.at(-1);
  if (!last) return null;
  const question = messages.find(({ role }) => role === 'user')?.text.trim();
  return {
    id,
    title: truncate(question || 'New conversation', MAX_TITLE_LENGTH),
    updatedAt: last.createdAt,
    isRunning: runningAnswer(messages) !== null,
  };
}
