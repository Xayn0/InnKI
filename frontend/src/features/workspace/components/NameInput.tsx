import { useCallback, useRef, type KeyboardEvent, type RefCallback } from 'react';
import { cn } from '@/shared/lib/cn';

interface NameInputProps {
  name: string;
  onSubmit: (name: string) => void;
  onClose: () => void;
  className?: string;
}

export function NameInput({ name, onSubmit, onClose, className }: NameInputProps) {
  const isCancelled = useRef(false);
  const inputRef = useCallback<RefCallback<HTMLInputElement>>((input) => {
    if (!input) return;
    input.focus();
    input.select();
  }, []);

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    event.stopPropagation();
    if (event.key === 'Escape') isCancelled.current = true;
    if (event.key === 'Escape' || event.key === 'Enter') {
      event.preventDefault();

      const row = event.currentTarget.closest<HTMLElement>('[role=treeitem]');
      if (row) row.focus();
      else event.currentTarget.blur();
    }
  };

  return (
    <input
      ref={inputRef}
      aria-label="Name"
      name="name"
      autoComplete="off"
      spellCheck={false}
      maxLength={200}
      defaultValue={name}
      data-no-swipe
      onKeyDown={handleKeyDown}
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()}
      onBlur={(event) => {
        if (!isCancelled.current) onSubmit(event.currentTarget.value);
        onClose();
      }}
      className={cn(
        'h-6 min-w-0 flex-1 rounded-sm bg-surface-raised px-1 text-sm text-fg outline-2 outline-accent select-text pointer-coarse:h-8 pointer-coarse:text-base',
        className,
      )}
    />
  );
}
