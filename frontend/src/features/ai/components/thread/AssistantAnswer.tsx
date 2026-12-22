import { useDeferredValue } from 'react';
import { Markdown } from '@/features/blocks';
import type { AssistantMessage } from '../../state/thread';
import { ActivityLog } from './ActivityLog';
import { FailureNotice } from './FailureNotice';
import { ModelNotice } from './ModelNotice';

interface AssistantAnswerProps {
  answer: AssistantMessage;
  /** Only for the latest answer. */
  onRetry?: () => void;
}

/** One answer: what the assistant did, what it said, and what went wrong. */
export function AssistantAnswer({ answer, onRetry }: AssistantAnswerProps) {
  const { status, failure, changeCount } = answer;
  // Rendering math takes a moment. Deferring it keeps the pen smooth while an answer streams in.
  const text = useDeferredValue(answer.text);
  return (
    <div className="flex flex-col gap-1.5 text-sm">
      <ActivityLog activities={answer.activities} isRunning={status === 'running'} />
      {text && <Markdown>{text}</Markdown>}
      {status === 'done' && !text && (
        <p className="text-fg-muted">{describeChanges(changeCount)}</p>
      )}
      {status === 'stopped' && <p className="text-fg-muted">Stopped.</p>}
      {failure && <FailureNotice failure={failure} onRetry={onRetry} />}
      <ModelNotice answer={answer} />
    </div>
  );
}

function describeChanges(count: number): string {
  // Zero after reloading a document: only the text of a thread is saved.
  if (count === 0) return 'Answered on the canvas.';
  return count === 1 ? '1 change on the canvas.' : `${count} changes on the canvas.`;
}
