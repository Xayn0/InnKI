import { useRef, useState } from 'react';
import { LEGAL_PAGES } from '@/shared/lib/legalPages';
import { Button, Dialog, DialogClose, DialogContent, DialogFooter } from '@/shared/ui';
import { cancelNotice, continueAfterNotice, useNoticeStore } from '../state/noticeStore';

/** Says where questions go, before the first one is sent. Mount it once in the app shell. */
export function AssistantNotice() {
  const isOpen = useNoticeStore((s) => s.waiting !== null);
  const [isConfirmed, setIsConfirmed] = useState(false);
  /** Where the question was written, to go on from there. */
  const previousFocus = useRef<Element | null>(null);
  const close = () => {
    setIsConfirmed(false);
    cancelNotice();
  };
  const proceed = () => {
    setIsConfirmed(false);
    continueAfterNotice();
  };
  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && close()}>
      <DialogContent
        size="sm"
        onOpenAutoFocus={() => {
          previousFocus.current = document.activeElement;
        }}
        onCloseAutoFocus={() => {
          if (previousFocus.current instanceof HTMLElement) previousFocus.current.focus();
        }}
        title="Before your first question"
        description="The assistant is an AI that other companies run. Your question, the part of the document that it looks at and the conversation so far are sent to them."
      >
        <p className="text-pretty">
          When nothing else is available, a free AI model answers. Its provider may keep what you
          send and use it, for example to train AI. So{' '}
          <b className="font-medium">do not send anything confidential</b>.
        </p>
        <p className="mt-3 text-pretty text-fg-muted">
          The{' '}
          <a href={LEGAL_PAGES.privacy} target="_blank" rel="noreferrer" className="underline">
            privacy page
          </a>{' '}
          names the companies.
        </p>
        <label className="mt-4 flex cursor-pointer items-start gap-2.5 text-xs text-pretty text-fg-muted">
          <input
            type="checkbox"
            checked={isConfirmed}
            onChange={(event) => setIsConfirmed(event.target.checked)}
            className="mt-0.5 size-4 shrink-0 cursor-pointer accent-accent"
          />
          <span>
            I understand my canvas and questions go to external AI providers, including free models
            that may keep them, and I will not send confidential data.
          </span>
        </label>
        <DialogFooter>
          <DialogClose asChild>
            <Button>Cancel</Button>
          </DialogClose>
          <Button variant="primary" disabled={!isConfirmed} onClick={proceed}>
            Continue
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
