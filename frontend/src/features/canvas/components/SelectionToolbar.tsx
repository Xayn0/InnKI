import { useRef, type ReactNode } from 'react';
import { Copy, MessageCircle, Trash2 } from 'lucide-react';
import { useStore } from 'zustand';
import { Button, IconButton } from '@/shared/ui';
import { cn } from '@/shared/lib/cn';
import { useCanvas } from '../hooks/canvasContext';
import { useFollowView } from '../hooks/useFollowView';
import { placeSelectionToolbar } from '../layout/chromePlacement';
import { deleteSelection, duplicateSelection } from '../state/selectionActions';
import { selectionScreenRect } from '../state/selectionBounds';

interface SelectionToolbarProps {
  /** Receives the selection's box in client coordinates. */
  onAsk?: (anchor: DOMRect) => void;
  /** Shown next to the button that duplicates. */
  actions?: ReactNode;
}

/** Actions for the selected elements, floating next to them. Hidden while dragging. */
export function SelectionToolbar({ onAsk, actions }: SelectionToolbarProps) {
  const { store, view } = useCanvas();
  const ref = useRef<HTMLDivElement>(null);
  const hasSelection = useStore(store, (state) => state.selection.length > 0);
  // Without a selection it does not care, and so does not render at every stroke of the pen.
  const isShown = useStore(view, (state) => hasSelection && state.interaction.kind === 'idle');

  useFollowView(() => {
    const node = ref.current;
    const rect = selectionScreenRect(store, view);
    if (!node || !rect) return;
    const size = { width: node.offsetWidth, height: node.offsetHeight };
    const position = placeSelectionToolbar(rect, size, view.getState().viewport);
    node.style.visibility = position ? '' : 'hidden';
    if (position) node.style.transform = `translate(${position.x}px, ${position.y}px)`;
  });

  const ask = () => {
    const rect = selectionScreenRect(store, view);
    const origin = ref.current?.offsetParent?.getBoundingClientRect();
    if (!rect || !origin) return;
    onAsk?.(new DOMRect(origin.x + rect.x, origin.y + rect.y, rect.width, rect.height));
  };

  return (
    <div
      ref={ref}
      role="toolbar"
      aria-label="Selection"
      className={cn(
        'absolute top-0 left-0 flex w-max items-center gap-0.5 rounded-lg bg-surface-raised p-1 shadow-popover',
        !isShown && 'invisible',
      )}
    >
      {onAsk && (
        <Button variant="ghost" onClick={ask}>
          <MessageCircle aria-hidden />
          Ask AI
        </Button>
      )}
      <IconButton label="Duplicate" shortcut="Mod+D" onClick={() => duplicateSelection(store)}>
        <Copy />
      </IconButton>
      {actions}
      <IconButton label="Delete" shortcut="Delete" onClick={() => deleteSelection(store)}>
        <Trash2 />
      </IconButton>
    </div>
  );
}
