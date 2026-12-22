/** Draggable divider between two areas. Arrow keys resize too; a double click resets the size. */
import type { KeyboardEvent, PointerEvent } from 'react';
import { cn } from '@/shared/lib/cn';

interface ResizeHandleProps {
  label: string;
  value: number;
  limits: { min: number; max: number; initial: number };
  /** How much `value` changes when the divider moves one pixel to the right. */
  unitsPerPixel: () => number;
  onChange: (value: number) => void;
  /** Positions the handle; it is a thin vertical strip. */
  className?: string;
}

const KEYBOARD_STEP_PX = 24;

export function ResizeHandle({
  label,
  value,
  limits,
  unitsPerPixel,
  onChange,
  className,
}: ResizeHandleProps) {
  const { min, max, initial } = limits;
  const change = (next: number) => onChange(Math.min(max, Math.max(min, next)));

  const startDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const handle: HTMLElement = event.currentTarget;
    const startX = event.clientX;
    const units = unitsPerPixel();
    const drag = new AbortController();
    handle.setPointerCapture(event.pointerId);
    handle.addEventListener(
      'pointermove',
      (move) => change(value + (move.clientX - startX) * units),
      { signal: drag.signal },
    );
    handle.addEventListener('lostpointercapture', () => drag.abort(), { signal: drag.signal });
  };

  const handleKeyDown = (event: KeyboardEvent) => {
    const direction = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!direction) return;
    event.preventDefault();
    change(value + direction * KEYBOARD_STEP_PX * unitsPerPixel());
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={toPercent(value, min, max)}
      tabIndex={0}
      onPointerDown={startDrag}
      onDoubleClick={() => onChange(initial)}
      onKeyDown={handleKeyDown}
      className={cn(
        'group absolute inset-y-0 z-20 w-2 cursor-col-resize touch-none outline-none pointer-coarse:w-5',
        className,
      )}
    >
      <div className="mx-auto h-full w-0.5 bg-accent opacity-0 transition-opacity delay-75 duration-150 group-hover:opacity-60 group-focus-visible:opacity-100 group-active:opacity-100 pointer-coarse:hidden" />
      {/* Touch has no hover to reveal the divider, so a grip marks where to drag. */}
      <div className="absolute top-1/2 left-1/2 hidden h-9 w-1 -translate-1/2 rounded-full bg-border-strong group-active:bg-accent pointer-coarse:block" />
    </div>
  );
}

/** Screen readers get the position within the limits, because pixels mean little to them. */
function toPercent(value: number, min: number, max: number): number {
  return Math.round(((value - min) / (max - min)) * 100);
}
