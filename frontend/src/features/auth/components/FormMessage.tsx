import type { ReactNode } from 'react';
import { cn } from '@/shared/lib/cn';

interface FormMessageProps {
  tone: 'info' | 'error';
  children: ReactNode;
}

/** Something about the whole form, such as why the last attempt failed. */
export function FormMessage({ tone, children }: FormMessageProps) {
  return (
    <p
      role={tone === 'error' ? 'alert' : 'status'}
      className={cn(
        'rounded-md px-3 py-2 text-pretty',
        tone === 'error' ? 'bg-danger-soft text-danger' : 'bg-surface-active',
      )}
    >
      {children}
    </p>
  );
}
