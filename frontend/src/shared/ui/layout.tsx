import type { ReactNode } from 'react';
import { cn } from '@/shared/lib/cn';
import { formatShortcut } from '@/shared/lib/shortcut';

export function Kbd({ shortcut, className }: { shortcut: string; className?: string }) {
  return (
    <kbd className={cn('font-sans text-xs whitespace-nowrap text-fg-muted', className)}>
      {formatShortcut(shortcut)}
    </kbd>
  );
}

export function Separator({
  orientation = 'horizontal',
  className,
}: {
  orientation?: 'horizontal' | 'vertical';
  className?: string;
}) {
  return (
    <div
      role="separator"
      aria-orientation={orientation}
      className={cn(
        'shrink-0 self-stretch bg-border',
        orientation === 'horizontal' ? 'h-px' : 'w-px',
        className,
      )}
    />
  );
}

export function SettingsRow({
  title,
  description,
  children,
}: {
  title: string;
  description?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 py-3">
      <div className="max-w-80 min-w-0 flex-1 basis-44">
        <h3 className="font-medium">{title}</h3>
        {description && <p className="mt-0.5 text-pretty text-fg-muted">{description}</p>}
      </div>
      {children}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  children,
  className,
}: {
  icon?: ReactNode;
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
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
