import type { ReactNode } from 'react';
import { cn } from '@/shared/lib/cn';

interface EmptyStateProps {
  icon?: ReactNode;
  title: string;
  /** One sentence that says what goes here and how to start. */
  description?: ReactNode;
  /** Actions, usually one or two buttons. */
  children?: ReactNode;
  className?: string;
}

export function EmptyState({ icon, title, description, children, className }: EmptyStateProps) {
  return (
    <div className={cn('flex flex-col items-center px-6 py-10 text-center text-sm', className)}>
      {icon && (
        <span aria-hidden className="mb-3 text-fg-subtle [&_svg]:size-6 [&_svg]:stroke-[1.5]">
          {icon}
        </span>
      )}
      <p className="font-medium text-balance text-fg">{title}</p>
      {description && (
        <p className="mt-1 max-w-72 leading-normal text-pretty text-fg-muted">{description}</p>
      )}
      {children && <div className="mt-4 flex flex-wrap justify-center gap-2">{children}</div>}
    </div>
  );
}
