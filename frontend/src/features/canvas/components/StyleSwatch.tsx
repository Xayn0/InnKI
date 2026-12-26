import { cn } from '@/shared/lib/cn';
import { Tooltip } from '@/shared/ui';

interface StyleSwatchProps {
  kind: 'color' | 'size';
  label: string;
  selected: boolean;
  onSelect: () => void;

  fill: string;

  diameter: number;
}

export function StyleSwatch({ kind, label, selected, onSelect, fill, diameter }: StyleSwatchProps) {
  return (
    <Tooltip content={label}>
      <button
        type="button"
        aria-label={label}
        aria-pressed={selected}
        onClick={onSelect}
        className={cn(
          'pressable flex size-8 shrink-0 items-center justify-center rounded-md text-fg-muted hover:bg-surface-hover pointer-coarse:size-10',

          kind === 'size' && selected && 'bg-surface-active text-fg',
        )}
      >
        <span
          className={cn(
            'flex size-6 items-center justify-center rounded-full',
            kind === 'color' && selected && 'ring-2 ring-accent',
          )}
        >
          <span
            className="rounded-full"
            style={{ width: diameter, height: diameter, backgroundColor: fill }}
          />
        </span>
      </button>
    </Tooltip>
  );
}
