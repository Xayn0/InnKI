import { cn } from '@/shared/lib/cn';
import { Tooltip } from '@/shared/ui';

interface StyleSwatchProps {
  label: string;
  selected: boolean;
  onSelect: () => void;
  /** CSS color of the dot. */
  fill: string;
  /** Diameter of the dot in pixels; the touch target around it stays the same. */
  diameter: number;
}

/** A dot that stands for a color or a size, ringed when selected. */
export function StyleSwatch({ label, selected, onSelect, fill, diameter }: StyleSwatchProps) {
  return (
    <Tooltip content={label}>
      <button
        type="button"
        aria-label={label}
        aria-pressed={selected}
        onClick={onSelect}
        className="pressable flex size-8 items-center justify-center rounded-md text-fg-muted hover:bg-surface-hover pointer-coarse:size-10"
      >
        <span
          className={cn(
            'flex size-6 items-center justify-center rounded-full',
            selected && 'text-fg ring-2 ring-accent',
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
