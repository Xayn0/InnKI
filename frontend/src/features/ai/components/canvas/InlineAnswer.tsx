import { useCallback, useMemo } from 'react';
import { cn } from '@/shared/lib/cn';
import { mergeRefs } from '@/shared/lib/mergeRefs';
import { Button } from '@/shared/ui';
import { useAnswerView } from '../../hooks/assistantHooks';
import { firstSubstituteId } from '../../lib/substitute';
import { isDocument } from '../../proposals/PendingProposal';
import { retryAssistant, stopAssistant } from '../../run/runAssistant';
import { getSession, useAssistantStore, useSession } from '../../state/assistantStore';
import { afterNotice } from '../../state/noticeStore';
import { AssistantAnswer } from '../thread/AssistantAnswer';
import { ProposedDocument } from '../thread/ProposedDocument';

interface InlineAnswerProps {
  documentId: string;
  documentTitle: string;

  onNothingToRead: () => void;
}

function isNothingToRead(documentId: string): boolean {
  const session = getSession(documentId);
  const message = session.thread.at(-1);
  const answer = message?.role === 'assistant' ? message : null;
  const isRunning = answer?.status === 'running';
  const hasWords = answer !== null && (answer.text !== '' || answer.status === 'failed');
  const hasDocs = session.pending.some(isDocument);
  return !isRunning && !hasWords && !hasDocs;
}

export function InlineAnswer({ documentId, documentTitle, onNothingToRead }: InlineAnswerProps) {
  const answerViewRef = useAnswerView(documentId);
  const emptyWatchRef = useCallback(
    (node: HTMLDivElement | null) => {
      if (!node) return;
      const check = () => {
        if (isNothingToRead(documentId)) onNothingToRead();
      };
      check();
      return useAssistantStore.subscribe(check);
    },
    [documentId, onNothingToRead],
  );
  const rootRef = useMemo(
    () => mergeRefs(answerViewRef, emptyWatchRef),
    [answerViewRef, emptyWatchRef],
  );
  const message = useSession(documentId, ({ thread }) => thread.at(-1));
  const substituteId = useSession(documentId, ({ thread }) => firstSubstituteId(thread));
  const proposedDocuments = useSession(documentId, ({ pending }) => pending).filter(isDocument);
  const answer = message?.role === 'assistant' ? message : null;

  const isRunning = answer?.status === 'running';

  return (
    <div ref={rootRef} className={cn('flex gap-3', isRunning && 'items-center')}>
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
