import type { ReactNode } from 'react';

interface SettingsRowProps {
  title: string;
  description?: ReactNode;
  /** The control that changes the setting. */
  children?: ReactNode;
}

/** One setting: what it does on the left, its control on the right or, without room, below. */
export function SettingsRow({ title, description, children }: SettingsRowProps) {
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
