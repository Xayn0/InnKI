import type { ReactNode } from 'react';

interface FieldProps {
  id: string;
  label: string;

  aside?: ReactNode;
  children: ReactNode;
}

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
