import { allThreads, useSession } from '../state/assistantStore';
import { runningAnswer } from '../state/thread';

/** For showing activity outside the panel, e.g. on the button that opens it. */
export function useAssistantStatus(documentId: string): {
  isRunning: boolean;
  pendingCount: number;
} {
  const isRunning = useSession(documentId, (session) =>
    Object.values(allThreads(session)).some((thread) => runningAnswer(thread) !== null),
  );
  const pendingCount = useSession(documentId, ({ pending }) => pending.length);
  return { isRunning, pendingCount };
}
