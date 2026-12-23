/**
 * Free models step in when Claude is not available. They misread handwriting more often, so the user
 * should know when one of them answered in Claude's place.
 */
import { isClaude } from '../state/modelStore';
import { AUTO_MODEL } from '../state/settingsStore';
import type { ThreadMessage } from '../state/thread';

/** Whether a free model gave this answer although the user could expect Claude. */
export function isFromSubstitute(message: ThreadMessage): boolean {
  if (message.role !== 'assistant') return false;
  const { status, request, model } = message;
  // Until the run is over, and if it failed, there is no result to be careful about.
  if (status === 'running' || status === 'failed' || !request || !model) return false;
  return !isClaude(model.id) && (request.model === AUTO_MODEL || isClaude(request.model));
}

/** The answer of a thread where this is explained. Later ones only mention it. */
export function firstSubstituteId(thread: readonly ThreadMessage[]): string | undefined {
  return thread.find(isFromSubstitute)?.id;
}
