import { useCallback, useMemo, useRef, type ReactNode } from 'react';
import { Copy, Maximize2, MessageCircle, Minimize2, Trash2 } from 'lucide-react';
import { useStore } from 'zustand';
import { Button, IconButton } from '@/shared/ui';
import { cn } from '@/shared/lib/cn';
import { mergeRefs } from '@/shared/lib/mergeRefs';
import { useCanvas } from '../hooks/canvasContext';
import { useFollowView } from '../hooks/useFollowView';
import { placeSelectionToolbar } from '../layout/chromePlacement';
import { pickElements } from '../model/elements';
import { canScaleElements } from '../model/scale';
import {
  deleteSelection,
  duplicateSelection,
  resizeSelection,
  type Nudge,
} from '../state/selectionActions';
import { selectionScreenRect } from '../state/selectionBounds';

const SHRINK_FACTOR = 0.85;
const GROW_FACTOR = 1 / SHRINK_FACTOR;

interface SelectionToolbarProps {
  onAsk?: (anchor: DOMRect) => void;

  actions?: ReactNode;
}

export function SelectionToolbar({ onAsk, actions }: SelectionToolbarProps) {
  const { store, view } = useCanvas();
  const ref = useRef<HTMLDivElement>(null);
  const lastResize = useRef<Nudge | null>(null);
  const hasSelection = useStore(store, (state) => state.selection.length > 0);
  const canScale = useStore(store, (state) =>
    canScaleElements(pickElements(state.scene, state.selection)),
  );

  const isShown = useStore(view, (state) => hasSelection && state.interaction.kind === 'idle');

  const follow = useCallback(
    (node: HTMLDivElement) => {
      const rect = selectionScreenRect(store, view);
      if (!rect) return;
      const size = { width: node.offsetWidth, height: node.offsetHeight };
      const position = placeSelectionToolbar(rect, size, view.getState().viewport);
      node.style.visibility = position ? '' : 'hidden';
      if (position) node.style.transform = `translate(${position.x}px, ${position.y}px)`;
    },
    [store, view],
  );
  const followRef = useFollowView<HTMLDivElement>(follow);
  const mergedRef = useMemo(() => mergeRefs(ref, followRef), [followRef]);

  const ask = () => {
    const rect = selectionScreenRect(store, view);
    const origin = ref.current?.offsetParent?.getBoundingClientRect();
    if (!rect || !origin) return;
    onAsk?.(new DOMRect(origin.x + rect.x, origin.y + rect.y, rect.width, rect.height));
  };

  return (
    <div
      ref={mergedRef}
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
      {canScale && (
        <>
          <IconButton
            label="Make smaller"
            onClick={() => {
              lastResize.current = resizeSelection(store, SHRINK_FACTOR, lastResize.current);
            }}
          >
            <Minimize2 />
          </IconButton>
          <IconButton
            label="Make larger"
            onClick={() => {
              lastResize.current = resizeSelection(store, GROW_FACTOR, lastResize.current);
            }}
          >
            <Maximize2 />
          </IconButton>
        </>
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
