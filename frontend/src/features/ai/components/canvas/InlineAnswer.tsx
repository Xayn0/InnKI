import { useEffect, useRef } from 'react';
import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui';
import { useAnswerView } from '../../hooks/useAnswerView';
import { retryAssistant, stopAssistant } from '../../run/runAssistant';
import { selectSession, useAssistantStore } from '../../state/assistantStore';
import { AssistantAnswer } from '../thread/AssistantAnswer';

interface InlineAnswerProps {
  documentId: string;
  documentTitle: string;
  /** The assistant finished without words: its result is on the canvas. */
  onNothingToRead: () => void;
}

/** The latest answer of a document, shown inside the ask popover. */
export function InlineAnswer({ documentId, documentTitle, onNothingToRead }: InlineAnswerProps) {
  const ref = useRef<HTMLDivElement>(null);
  useAnswerView(documentId, ref);
  const message = useAssistantStore((state) => selectSession(documentId)(state).thread.at(-1));
  const answer = message?.role === 'assistant' ? message : null;

  const isRunning = answer?.status === 'running';
  const hasWords = answer !== null && (answer.text !== '' || answer.failure !== undefined);
  useEffect(() => {
    if (!isRunning && !hasWords) onNothingToRead();
  }, [isRunning, hasWords, onNothingToRead]);

  return (
    <div ref={ref} className={cn('flex gap-3', isRunning && 'items-center')}>
      <div className="min-w-0 flex-1">
        {answer && (
          <AssistantAnswer
            answer={answer}
            onRetry={() => retryAssistant(documentId, documentTitle)}
          />
        )}
      </div>
      {isRunning && (
        <Button size="sm" onClick={() => stopAssistant(documentId)}>
          Stop
        </Button>
      )}
    </div>
  );
}
