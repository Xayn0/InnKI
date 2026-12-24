import { memo, useRef } from 'react';
import { useStore } from 'zustand';
import { cn } from '@/shared/lib/cn';
import { useCanvas } from '../hooks/canvasContext';
import { useFollowView } from '../hooks/useFollowView';
import { ElementContent, type ContentElement } from './ElementContent';

interface ContentItemProps {
  element: ContentElement;
  /** On a white PDF page, where text must be dark in every theme. */
  onPage: boolean;
  /** Part of a pending AI proposal. */
  ghost?: boolean;
}

/** Positions one HTML element in the world and shows whether it is dragged or about to go. */
export const ContentItem = memo(function ContentItem({
  element,
  onPage,
  ghost = false,
}: ContentItemProps) {
  const { store, view } = useCanvas();
  const ref = useRef<HTMLDivElement>(null);
  const { id } = element;

  const isReplaced = useStore(store, (state) =>
    state.preview.some((item) => item.replacesIds.includes(id)),
  );
  const isErased = useStore(
    view,
    ({ interaction }) => interaction.kind === 'erasing' && interaction.ids.has(id),
  );
  const isEditing = useStore(view, (state) => state.editing?.element.id === id);

  useFollowView(() => {
    if (!ref.current) return;
    const { interaction } = view.getState();
    const isDragged =
      interaction.kind === 'moving' && !ghost && store.getState().selection.includes(id);
    const { x, y } = isDragged ? interaction.offset : { x: 0, y: 0 };
    ref.current.style.translate = `${x}px ${y}px`;
  });

  return (
    <div
      ref={ref}
      data-element-id={id}
      style={{
        left: element.x,
        top: element.y,
        width: element.width,
        height: element.height,
      }}
      className={cn('absolute', !ghost && (isReplaced || isErased) && 'opacity-25')}
    >
      {!(element.type === 'text' && isEditing) && (
        <ElementContent element={element} onPage={onPage} ghost={ghost} />
      )}
    </div>
  );
});
