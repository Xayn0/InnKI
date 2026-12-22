import { useLayoutEffect, useRef } from 'react';
import { useAnswerView } from '../../hooks/useAnswerView';
import { retryAssistant } from '../../run/runAssistant';
import { selectSession, useAssistantStore } from '../../state/assistantStore';
import { AssistantAnswer } from './AssistantAnswer';
import { ThreadIntro } from './ThreadIntro';

interface ThreadProps {
  documentId: string;
  documentTitle: string;
}

/** Closer than this to the end, the thread keeps following the answer as it grows. */
const FOLLOW_DISTANCE = 48;

export function Thread({ documentId, documentTitle }: ThreadProps) {
  const thread = useAssistantStore((state) => selectSession(documentId)(state).thread);
  const ref = useRef<HTMLDivElement>(null);
  const isFollowing = useRef(true);
  useAnswerView(documentId, ref);

  const messageCount = thread.length;
  useLayoutEffect(() => {
    // A new question always scrolls into view, also when the user was reading further up.
    isFollowing.current = true;
  }, [messageCount]);

  useLayoutEffect(() => {
    const element = ref.current;
    if (element && isFollowing.current) element.scrollTop = element.scrollHeight;
  }, [thread]);

  const updateFollowing = () => {
    const element = ref.current;
    if (!element) return;
    const distance = element.scrollHeight - element.scrollTop - element.clientHeight;
    isFollowing.current = distance < FOLLOW_DISTANCE;
  };

  return (
    <div
      ref={ref}
      role="log"
      aria-label="Conversation"
      onScroll={updateFollowing}
      className="min-h-0 flex-1 touch-pan-y overflow-y-auto overscroll-contain p-3"
    >
      {thread.length === 0 && <ThreadIntro documentId={documentId} />}
      <ol className="flex flex-col gap-3">
        {thread.map((message, index) =>
          message.role === 'user' ? (
            <li
              key={message.id}
              className="mt-2 max-w-[88%] self-end rounded-lg bg-surface-active px-3 py-1.5 text-sm wrap-anywhere whitespace-pre-wrap first:mt-0"
            >
              {message.text}
            </li>
          ) : (
            <li key={message.id}>
              <AssistantAnswer
                answer={message}
                onRetry={
                  index === thread.length - 1
                    ? () => retryAssistant(documentId, documentTitle)
                    : undefined
                }
              />
            </li>
          ),
        )}
      </ol>
    </div>
  );
}
