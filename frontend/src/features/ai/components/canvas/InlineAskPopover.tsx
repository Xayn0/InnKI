/**
 * A small prompt next to a lasso selection. It stays open while the assistant works. Results go
 * to the canvas; if the assistant answers in words and the panel is closed, they appear here.
 */
import { useMemo, useRef, useState } from 'react';
import { Popover, PopoverAnchor, PopoverContent } from '@/shared/ui';
import type { AgentMode } from '../../protocol';
import { isAnswerVisible } from '../../run/answerViews';
import { isUserChoosing } from '../../run/noteLibrary';
import { runAssistant, stopAssistant } from '../../run/runAssistant';
import { useIsRunning } from '../../state/assistantStore';
import { afterNotice, useNoticeStore } from '../../state/noticeStore';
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

/** The popover (w-88) with a margin on both sides, in pixels. */
const SPACE_BESIDE = 368;

export function InlineAskPopover({
  documentId,
  documentTitle = '',
  anchor,
  onClose,
}: InlineAskPopoverProps) {
  const [text, setText] = useState('');
  const [hasAsked, setHasAsked] = useState(false);
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const isRunning = useIsRunning(documentId);
  const virtualAnchor = useMemo(
    () => ({ current: { getBoundingClientRect: () => anchor } }),
    [anchor],
  );

  const ask = (instruction: string, mode?: AgentMode) =>
    afterNotice(() => {
      void runAssistant({ documentId, documentTitle, instruction, mode });
      // An open panel already shows the answer, and a second copy would only cover the canvas.
      if (isAnswerVisible(documentId)) onClose();
      else setHasAsked(true);
    });
  const stop = () => stopAssistant(documentId);

  return (
    <Popover open onOpenChange={(open) => !open && onClose()}>
      <PopoverAnchor virtualRef={virtualAnchor} />
      <PopoverContent
        aria-label="Ask about the selection"
        // Beside the selection, where it does not cover the next line, if there is room.
        side={anchor.right + SPACE_BESIDE < window.innerWidth ? 'right' : 'bottom'}
        align="start"
        className="w-88"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          // On a tablet, focusing the field would open the on-screen keyboard over the quick actions.
          const popover = event.currentTarget as HTMLElement;
          (window.matchMedia('(pointer: fine)').matches ? fieldRef.current : popover)?.focus();
        }}
        onKeyDown={(event) => {
          // On a tablet with a keyboard, typing starts in the field all the same.
          const isTyping = event.key.length === 1 && !event.ctrlKey && !event.metaKey;
          if (isTyping && event.target === event.currentTarget) fieldRef.current?.focus();
        }}
        onFocusOutside={(event) => {
          // These take the focus for a moment, and the question must still be here afterwards.
          if (useNoticeStore.getState().waiting || isUserChoosing()) event.preventDefault();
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
            <QuickActions onRun={ask} hasSelection disabled={isRunning} />
            <AskField
              ref={fieldRef}
              documentId={documentId}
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
