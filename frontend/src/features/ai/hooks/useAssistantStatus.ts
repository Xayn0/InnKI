import { useIsRunning, useSession } from '../state/assistantStore';

/** For showing activity outside the panel, e.g. on the button that opens it. */
export function useAssistantStatus(documentId: string): {
  isRunning: boolean;
  pendingCount: number;
} {
  const isRunning = useIsRunning(documentId);
  const pendingCount = useSession(documentId, ({ pending }) => pending.length);
  return { isRunning, pendingCount };
}
