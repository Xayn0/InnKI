import type { ReactNode } from 'react';

interface DefinitionTableProps {
  title: string;
  rows: ReadonlyArray<{ label: string; value: ReactNode }>;
}

/** Two-column reference list, e.g. gestures or shortcuts and what they do. */
export function DefinitionTable({ title, rows }: DefinitionTableProps) {
  return (
    <section className="py-3">
      <h3 className="font-medium">{title}</h3>
      <dl className="mt-1.5">
        {rows.map(({ label, value }) => (
          <div
            key={label}
            className="flex items-baseline justify-between gap-6 border-b border-border py-2 last:border-b-0"
          >
            <dt className="text-fg-muted">{label}</dt>
            <dd className="text-right">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
