import { useEffect, useRef } from 'react';
import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui';
import { useAnswerView } from '../../hooks/useAnswerView';
import { firstSubstituteId } from '../../lib/substitute';
import { isDocument } from '../../proposals/PendingProposal';
import { retryAssistant, stopAssistant } from '../../run/runAssistant';
import { useSession } from '../../state/assistantStore';
import { afterNotice } from '../../state/noticeStore';
import { AssistantAnswer } from '../thread/AssistantAnswer';
import { ProposedDocument } from '../thread/ProposedDocument';

interface InlineAnswerProps {
  documentId: string;
  documentTitle: string;
  /** The assistant finished without words or a new document: its result is on the canvas. */
  onNothingToRead: () => void;
}

/** The latest answer of a document, shown inside the ask popover. */
export function InlineAnswer({ documentId, documentTitle, onNothingToRead }: InlineAnswerProps) {
  const ref = useRef<HTMLDivElement>(null);
  useAnswerView(documentId, ref);
  const message = useSession(documentId, ({ thread }) => thread.at(-1));
  const substituteId = useSession(documentId, ({ thread }) => firstSubstituteId(thread));
  const proposedDocuments = useSession(documentId, ({ pending }) => pending).filter(isDocument);
  const answer = message?.role === 'assistant' ? message : null;

  const isRunning = answer?.status === 'running';
  const hasWords = answer !== null && (answer.text !== '' || answer.status === 'failed');
  const isEmpty = !hasWords && proposedDocuments.length === 0;
  useEffect(() => {
    if (!isRunning && isEmpty) onNothingToRead();
  }, [isRunning, isEmpty, onNothingToRead]);

  return (
    <div ref={ref} className={cn('flex gap-3', isRunning && 'items-center')}>
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        {answer && (
          <AssistantAnswer
            answer={answer}
            explainsSubstitute={answer.id === substituteId}
            onRetry={() => afterNotice(() => retryAssistant(documentId, documentTitle))}
          />
        )}
        {proposedDocuments.map((proposal) => (
          <ProposedDocument key={proposal.id} documentId={documentId} proposal={proposal} />
        ))}
      </div>
      {isRunning && (
        <Button size="sm" onClick={() => stopAssistant(documentId)}>
          Stop
        </Button>
      )}
    </div>
  );
}
