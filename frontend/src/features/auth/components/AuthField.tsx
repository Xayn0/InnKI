import { useId, type ComponentProps } from 'react';
import { Input } from '@/shared/ui';

interface AuthFieldProps extends ComponentProps<typeof Input> {
  label: string;
  error?: string;
  /** Shown below the field while there is no error. */
  hint?: string;
}

/** A labelled input with its error or hint, connected for screen readers. */
export function AuthField({ label, error, hint, ...inputProps }: AuthFieldProps) {
  const id = useId();
  const message = error ?? hint;

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-xs font-medium">
        {label}
      </label>
      <Input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={message ? `${id}-message` : undefined}
        {...inputProps}
      />
      {message && (
        <p id={`${id}-message`} className={error ? 'text-xs text-danger' : 'text-xs text-fg-muted'}>
          {message}
        </p>
      )}
    </div>
  );
}
