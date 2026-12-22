/**
 * A small prompt next to a lasso selection. It stays open while the assistant works. Results go
 * to the canvas; if the assistant answers in words and the panel is closed, they appear here.
 */
import { useMemo, useRef, useState } from 'react';
import { Popover, PopoverAnchor, PopoverContent } from '@/shared/ui';
import type { AgentMode } from '../../protocol';
import { isAnswerVisible } from '../../run/answerViews';
import { runAssistant, stopAssistant } from '../../run/runAssistant';
import { selectSession, useAssistantStore } from '../../state/assistantStore';
import { runningAnswer } from '../../state/thread';
import { AskField } from '../composer/AskField';
import { QuickActions } from '../composer/QuickActions';
import { InlineAnswer } from './InlineAnswer';

export interface InlineAskPopoverProps {
  documentId: string;
  /** Gives the assistant a hint about the subject. */
  documentTitle?: string;
  /** The selection's box in client coordinates. */
  anchor: DOMRect;
  onClose: () => void;
}

export function InlineAskPopover({
  documentId,
  documentTitle = '',
  anchor,
  onClose,
}: InlineAskPopoverProps) {
  const [text, setText] = useState('');
  const [hasAsked, setHasAsked] = useState(false);
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const isRunning = useAssistantStore(
    (state) => runningAnswer(selectSession(documentId)(state).thread) !== null,
  );
  const virtualAnchor = useMemo(
    () => ({ current: { getBoundingClientRect: () => anchor } }),
    [anchor],
  );

  const ask = (instruction: string, mode?: AgentMode) => {
    void runAssistant({ documentId, documentTitle, instruction, mode });
    // An open panel already shows the answer, and a second copy would only cover the canvas.
    if (isAnswerVisible(documentId)) onClose();
    else setHasAsked(true);
  };
  const stop = () => stopAssistant(documentId);

  return (
    <Popover open onOpenChange={(open) => !open && onClose()}>
      <PopoverAnchor virtualRef={virtualAnchor} />
      <PopoverContent
        aria-label="Ask about the selection"
        className="w-88"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          // On a tablet, focusing would open the on-screen keyboard over the quick actions.
          if (window.matchMedia('(pointer: fine)').matches) fieldRef.current?.focus();
        }}
        onEscapeKeyDown={(event) => {
          if (!isRunning) return;
          event.preventDefault();
          stop();
        }}
      >
        {hasAsked ? (
          <InlineAnswer
            documentId={documentId}
            documentTitle={documentTitle}
            onNothingToRead={onClose}
          />
        ) : (
          <div className="flex flex-col gap-2">
            <QuickActions
              disabled={isRunning}
              onRun={({ instruction, mode }) => ask(instruction, mode)}
            />
            <AskField
              ref={fieldRef}
              value={text}
              onChange={setText}
              onSend={() => ask(text.trim())}
              onStop={stop}
              isRunning={isRunning}
              placeholder="Ask about the selection"
            />
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
