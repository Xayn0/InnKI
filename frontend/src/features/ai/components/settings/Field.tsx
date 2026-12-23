import type { ReactNode } from 'react';

interface FieldProps {
  /** The id of the control. */
  id: string;
  label: string;
  /** Shown at the end of the label's line, such as a link. */
  aside?: ReactNode;
  children: ReactNode;
}

/** A labeled control of a form. */
export function Field({ id, label, aside, children }: FieldProps) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between gap-2">
        <label htmlFor={id} className="font-medium">
          {label}
        </label>
        {aside}
      </div>
      {children}
    </div>
  );
}
