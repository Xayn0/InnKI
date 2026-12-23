import { Lasso, NotebookPen } from 'lucide-react';
import type { CanvasStatus } from '../../hooks/useCanvasStatus';

/** Tells the user what the assistant reads, and what "this" will mean to it. */
export function ContextChip({ status }: { status: CanvasStatus }) {
  const isSelection = status === 'selection';
  return (
    <span
      title={
        isSelection
          ? 'The assistant works on your selection. It can read the rest of the canvas, too.'
          : 'The assistant reads everything on this canvas, your handwriting included. Select something to be more specific.'
      }
      className="inline-flex items-center gap-1 rounded-sm bg-surface-hover px-1.5 py-0.5 text-xs text-fg-muted [&_svg]:size-3.5"
    >
      {isSelection ? <Lasso aria-hidden /> : <NotebookPen aria-hidden />}
      {isSelection ? 'Selection' : 'Whole canvas'}
    </span>
  );
}
