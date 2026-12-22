import { type ComponentProps, type CSSProperties, useImperativeHandle, useRef } from 'react';
import { cn } from '@/shared/lib/cn';
import { fieldClass } from './fieldStyles';
import { useAutosizeFallback } from './useAutosizeFallback';

interface TextareaProps extends Omit<ComponentProps<'textarea'>, 'rows'> {
  minRows?: number;
  /** The field grows with its text up to this many rows, then scrolls. */
  maxRows?: number;
}

export function Textarea({
  minRows = 2,
  maxRows = 8,
  className,
  style,
  ref,
  ...props
}: TextareaProps) {
  const innerRef = useRef<HTMLTextAreaElement>(null);
  // The element is mounted whenever React attaches the forwarded ref.
  useImperativeHandle(ref, () => innerRef.current!);
  useAutosizeFallback(innerRef, props.value);

  // Padding (py-2) and borders are part of the box, so add them to the text rows.
  const sizing: CSSProperties = {
    minHeight: `calc(${minRows}lh + 1rem + 2px)`,
    maxHeight: `calc(${maxRows}lh + 1rem + 2px)`,
    ...style,
  };

  return (
    <textarea
      ref={innerRef}
      rows={minRows}
      style={sizing}
      className={cn(
        fieldClass,
        'field-sizing-content resize-none overflow-y-auto py-2 leading-normal',
        className,
      )}
      {...props}
    />
  );
}
