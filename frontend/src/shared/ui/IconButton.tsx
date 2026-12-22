import type { ComponentProps } from 'react';
import { cn } from '@/shared/lib/cn';
import { Tooltip } from './Tooltip';

const SIZES = {
  sm: 'size-7',
  md: 'size-8',
};

export interface IconButtonProps extends Omit<ComponentProps<'button'>, 'aria-label'> {
  /** Accessible name, also shown as the tooltip. */
  label: string;
  /** Shortcut shown in the tooltip, e.g. "Mod+Z" (see `Kbd`). */
  shortcut?: string;
  tooltipSide?: ComponentProps<typeof Tooltip>['side'];
  size?: keyof typeof SIZES;
  /** Set only on toggles and tool pickers; exposes the state as `aria-pressed`. */
  active?: boolean;
}

/** Works as a Radix trigger: `<DropdownMenuTrigger asChild><IconButton .../></DropdownMenuTrigger>`. */
export function IconButton({
  label,
  shortcut,
  tooltipSide,
  size = 'md',
  active,
  type = 'button',
  className,
  children,
  ...props
}: IconButtonProps) {
  return (
    <Tooltip content={label} shortcut={shortcut} side={tooltipSide}>
      <button
        type={type}
        aria-label={label}
        aria-pressed={active}
        className={cn(
          'pressable inline-flex shrink-0 items-center justify-center rounded-md [&_svg]:size-4.5',
          'disabled:pointer-events-none disabled:opacity-40',
          active
            ? 'bg-accent-soft text-accent'
            : 'text-fg-muted hover:bg-surface-hover hover:text-fg active:bg-surface-active data-[state=open]:bg-surface-active data-[state=open]:text-fg',
          SIZES[size],
          'pointer-coarse:size-10 pointer-coarse:[&_svg]:size-5',
          className,
        )}
        {...props}
      >
        {children}
      </button>
    </Tooltip>
  );
}
