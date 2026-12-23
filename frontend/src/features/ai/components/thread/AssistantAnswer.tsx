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
  const { status, changeCount } = answer;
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
      {answer.status === 'failed' && <FailureNotice failure={answer.failure} onRetry={onRetry} />}
      {isFromSubstitute(answer) && <ModelNotice isBrief={!explainsSubstitute} />}
    </div>
  );
}

function describeChanges(count: number): string {
  // Zero after reloading a document: only the text of a thread is saved.
  if (count === 0) return 'Answered on the canvas.';
  return count === 1 ? '1 change on the canvas.' : `${count} changes on the canvas.`;
}
