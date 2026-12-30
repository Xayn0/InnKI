import { useMemo } from 'react';
import { mergeRefs } from '@/shared/lib/mergeRefs';
import { useAnswerView, useFollowEnd } from '../../hooks/assistantHooks';
import { firstSubstituteId } from '../../lib/substitute';
import { isDocument } from '../../proposals/PendingProposal';
import { retryAssistant } from '../../run/runAssistant';
import { useSession } from '../../state/assistantStore';
import { afterNotice } from '../../state/noticeStore';
import { AssistantAnswer } from './AssistantAnswer';
import { ProposedDocument } from './ProposedDocument';
import { ThreadIntro } from './ThreadIntro';

interface ThreadProps {
  documentId: string;
  documentTitle: string;
  isPdf: boolean;
}

export function Thread({ documentId, documentTitle, isPdf }: ThreadProps) {
  const thread = useSession(documentId, (session) => session.thread);
  const proposedDocuments = useSession(documentId, ({ pending }) => pending).filter(isDocument);
  const answerViewRef = useAnswerView(documentId);
  const { scrollerRef, listRef, handleScroll } = useFollowEnd(
    thread.length + proposedDocuments.length,
  );
  const rootRef = useMemo(
    () => mergeRefs(answerViewRef, scrollerRef),
    [answerViewRef, scrollerRef],
  );
  const substituteId = firstSubstituteId(thread);

  return (
    <div
      ref={rootRef}
      role="log"
      aria-label="Conversation"
      onScroll={handleScroll}
      className="min-h-0 flex-1 touch-pan-y overflow-y-auto overscroll-contain p-3"
    >
      {thread.length === 0 && <ThreadIntro documentId={documentId} isPdf={isPdf} />}
      <ol ref={listRef} className="flex flex-col gap-3">
        {thread.map((message, index) =>
          message.role === 'user' ? (
            <li
              key={message.id}
              className="mt-4 rounded-lg bg-surface-hover px-2.5 py-1.5 text-sm wrap-anywhere whitespace-pre-wrap first:mt-0"
            >
              {message.text}
            </li>
          ) : (
            <li key={message.id} className="px-2.5">
              <AssistantAnswer
                answer={message}
                explainsSubstitute={message.id === substituteId}
                onRetry={
                  index === thread.length - 1
                    ? () => afterNotice(() => retryAssistant(documentId, documentTitle))
                    : undefined
                }
              />
            </li>
          ),
        )}
        {proposedDocuments.map((proposal) => (
          <li key={proposal.id}>
            <ProposedDocument documentId={documentId} proposal={proposal} />
          </li>
        ))}
      </ol>
    </div>
  );
}
