import { isClaude } from '../state/modelStore';
import type { ThreadMessage } from '../state/thread';

export function isFromSubstitute(message: ThreadMessage): boolean {
  if (message.role !== 'assistant') return false;
  const { status, request, model } = message;

  if (status === 'running' || status === 'failed' || !request || !model) return false;
  return !isClaude(model.id) && isClaude(request.model);
}

export function firstSubstituteId(thread: readonly ThreadMessage[]): string | undefined {
  return thread.find(isFromSubstitute)?.id;
}
