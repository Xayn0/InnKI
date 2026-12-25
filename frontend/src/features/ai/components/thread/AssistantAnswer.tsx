import { useDeferredValue } from 'react';
import { Markdown } from '@/features/blocks';
import { isFromSubstitute } from '../../lib/substitute';
import type { AssistantMessage } from '../../state/thread';
import { ActivityLog } from './ActivityLog';
import { FailureNotice } from './FailureNotice';
import { ModelNotice } from './ModelNotice';

interface AssistantAnswerProps {
  answer: AssistantMessage;
  /** The first answer of its thread that came from a free model says what that means. */
  explainsSubstitute: boolean;
  /** Only for the latest answer. */
  onRetry?: () => void;
}

/** One answer: what the assistant did, what it said, and what went wrong. */
export function AssistantAnswer({ answer, explainsSubstitute, onRetry }: AssistantAnswerProps) {
  const { status } = answer;
  // Rendering math takes a moment. Deferring it keeps the pen smooth while an answer streams in.
  const text = useDeferredValue(answer.text);
  return (
    <div className="flex flex-col gap-1.5 text-sm">
      <ActivityLog activities={answer.activities} isRunning={status === 'running'} />
      {text && <Markdown>{text}</Markdown>}
      {status === 'done' && !text && <p className="text-fg-muted">{describeResult(answer)}</p>}
      {status === 'stopped' && <p className="text-fg-muted">Stopped.</p>}
      {answer.status === 'failed' && <FailureNotice failure={answer.failure} onRetry={onRetry} />}
      {answer.model && (
        <ModelNotice
          model={answer.model}
          isSubstitute={isFromSubstitute(answer)}
          isBrief={!explainsSubstitute}
        />
      )}
    </div>
  );
}

function describeResult({ changeCount, documentCount }: AssistantMessage): string {
  const changes = changeCount === 1 ? '1 change' : `${changeCount} changes`;
  const drafts = documentCount === 1 ? '1 new draft' : `${documentCount} new drafts`;
  if (changeCount > 0 && documentCount > 0) return `${changes} on the canvas and ${drafts}.`;
  if (documentCount > 0) return `${drafts}.`;
  // Both are zero after reloading a document: only the text of a thread is saved.
  return changeCount > 0 ? `${changes} on the canvas.` : 'Answered on the canvas.';
}
