import { useId, type KeyboardEvent, type ReactNode, type Ref } from 'react';
import { ArrowUp, Square } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { IconButton, Textarea } from '@/shared/ui';
import { LIMITS } from '../../protocol';

interface AskFieldProps {
  value: string;
  onChange: (text: string) => void;
  onSend: () => void;
  onStop: () => void;
  /** While the assistant works, the send button turns into a stop button. */
  isRunning: boolean;
  placeholder: string;
  /** Shown above the text. */
  header?: ReactNode;
  /** Shown left of the send button. Without it, the button sits beside the text. */
  footer?: ReactNode;
  ref?: Ref<HTMLTextAreaElement>;
}

/** Text field and send button in one frame. Enter sends, Shift+Enter starts a new line. */
export function AskField({
  value,
  onChange,
  onSend,
  onStop,
  isRunning,
  placeholder,
  header,
  footer,
  ref,
}: AskFieldProps) {
  const id = useId();
  const canSend = !isRunning && value.trim() !== '';

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // While composing (Chinese, Japanese, handwriting input), Enter confirms a word.
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    if (canSend) onSend();
  };

  return (
    <div className="rounded-lg border border-border-strong bg-surface-raised transition-colors duration-100 focus-within:border-fg-subtle">
      {header && <div className="flex gap-0.5 px-1.5 pt-1.5">{header}</div>}
      <label htmlFor={id} className="sr-only">
        Ask the assistant
      </label>
      <div className={cn(!footer && 'flex items-end')}>
        <Textarea
          ref={ref}
          id={id}
          minRows={1}
          maxRows={6}
          maxLength={LIMITS.instruction}
          value={value}
          placeholder={placeholder}
          enterKeyHint="send"
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={handleKeyDown}
          className="border-0 bg-transparent outline-none focus-visible:outline-none"
        />
        <div className={cn('flex items-center gap-1', footer ? 'p-1.5' : 'p-1')}>
          {footer}
          {isRunning ? (
            <IconButton
              label="Stop"
              shortcut="Esc"
              tooltipSide="top"
              onClick={onStop}
              className="ml-auto bg-surface-active text-fg [&_svg]:fill-current"
            >
              <Square className="scale-75" />
            </IconButton>
          ) : (
            <IconButton
              label="Send"
              shortcut="Enter"
              tooltipSide="top"
              disabled={!canSend}
              onClick={onSend}
              className="ml-auto bg-accent text-accent-fg hover:bg-accent-hover hover:text-accent-fg active:bg-accent-hover disabled:bg-surface-active disabled:text-fg-muted disabled:opacity-100"
            >
              <ArrowUp />
            </IconButton>
          )}
        </div>
      </div>
    </div>
  );
}
