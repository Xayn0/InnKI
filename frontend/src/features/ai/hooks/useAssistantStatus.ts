import { useAssistantStore, selectSession } from '../state/assistantStore';
import { runningAnswer } from '../state/thread';

/** For showing activity outside the panel, e.g. on the button that opens it. */
export function useAssistantStatus(documentId: string): {
  isRunning: boolean;
  pendingCount: number;
} {
  const { thread, pending } = useAssistantStore(selectSession(documentId));
  return { isRunning: runningAnswer(thread) !== null, pendingCount: pending.length };
}
