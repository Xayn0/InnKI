import { useId, type ComponentProps, type ReactNode } from 'react';
import { Input } from '@/shared/ui';

interface AuthFieldProps extends ComponentProps<typeof Input> {
  label: string;
  error?: string | null;
  /** Shown below the field while there is no error. */
  hint?: string;
  /** Lies over the end of the input, which has to leave room for it. */
  children?: ReactNode;
}

/** A labelled input with its error or hint, connected for screen readers. */
export function AuthField({ label, error, hint, children, ...inputProps }: AuthFieldProps) {
  const id = useId();
  const message = error || hint;

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-xs font-medium">
        {label}
      </label>
      <div className="relative">
        <Input
          id={id}
          aria-invalid={error ? true : undefined}
          aria-describedby={message ? `${id}-message` : undefined}
          {...inputProps}
        />
        {children}
      </div>
      {message && (
        <p id={`${id}-message`} className={error ? 'text-xs text-danger' : 'text-xs text-fg-muted'}>
          {message}
        </p>
      )}
    </div>
  );
}
