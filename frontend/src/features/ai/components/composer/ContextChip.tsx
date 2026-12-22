import { Lasso, ScanEye } from 'lucide-react';
import type { CanvasStatus } from '../../hooks/useCanvasStatus';

/** Tells the user what "this" will mean to the assistant. */
export function ContextChip({ status }: { status: CanvasStatus }) {
  const isSelection = status === 'selection';
  return (
    <span
      title={
        isSelection
          ? 'The assistant looks at your selection and what is around it.'
          : 'The assistant looks at what is on screen. Select something to be more specific.'
      }
      className="inline-flex items-center gap-1 rounded-sm bg-surface-hover px-1.5 py-0.5 text-xs text-fg-muted [&_svg]:size-3.5"
    >
      {isSelection ? <Lasso aria-hidden /> : <ScanEye aria-hidden />}
      {isSelection ? 'Selection' : 'Visible area'}
    </span>
  );
}
