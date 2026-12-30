import { ChevronDown } from 'lucide-react';
import { type ComponentProps, type CSSProperties, useCallback, useMemo } from 'react';
import { cn } from '@/shared/lib/cn';
import { mergeRefs } from '@/shared/lib/mergeRefs';

const FIELD_CLASS =
  'block w-full rounded-md border border-border-strong bg-surface-raised px-2.5 text-sm text-fg transition-colors duration-100 placeholder:text-fg-muted hover:border-fg-subtle focus-visible:border-accent focus-visible:outline-1 focus-visible:-outline-offset-1 disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-danger aria-invalid:outline-danger pointer-coarse:text-base';

export function Input({ className, ...props }: ComponentProps<'input'>) {
  return <input className={cn(FIELD_CLASS, 'h-8 pointer-coarse:h-10', className)} {...props} />;
}

export function Select({ className, children, ...props }: ComponentProps<'select'>) {
  return (
    <span className={cn('relative block', className)}>
      <select
        className={cn(
          FIELD_CLASS,
          'h-8 cursor-default appearance-none truncate pr-8 pointer-coarse:h-10',
        )}
        {...props}
      >
        {children}
      </select>
      <ChevronDown
        aria-hidden
        className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-fg-muted"
      />
    </span>
  );
}

interface TextareaProps extends Omit<ComponentProps<'textarea'>, 'rows'> {
  minRows?: number;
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
  const value = props.value;
  const autosizeRef = useCallback(
    (field: HTMLTextAreaElement | null) => {
      if (!field) return;
      const isUncontrolled = value === undefined;
      if (typeof CSS !== 'undefined' && CSS.supports('field-sizing', 'content')) return;
      const resize = () => {
        field.style.height = 'auto';
        field.style.height = `${field.scrollHeight + (field.offsetHeight - field.clientHeight)}px`;
      };
      resize();
      if (!isUncontrolled) return;
      field.addEventListener('input', resize);
      return () => field.removeEventListener('input', resize);
    },
    [value],
  );
  const mergedRef = useMemo(() => mergeRefs(ref, autosizeRef), [ref, autosizeRef]);

  const sizing: CSSProperties = {
    minHeight: `calc(${minRows}lh + 1rem + 2px)`,
    maxHeight: `calc(${maxRows}lh + 1rem + 2px)`,
    ...style,
  };

  return (
    <textarea
      ref={mergedRef}
      rows={minRows}
      style={sizing}
      className={cn(
        FIELD_CLASS,
        'field-sizing-content resize-none overflow-y-auto py-2 leading-normal',
        className,
      )}
      {...props}
    />
  );
}
