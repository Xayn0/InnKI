import { memo, useCallback } from 'react';
import { useStore } from 'zustand';
import { cn } from '@/shared/lib/cn';
import { useCanvas } from '../hooks/canvasContext';
import { useFollowView } from '../hooks/useFollowView';
import { previewScaleFor } from '../model/scale';
import { ElementContent, type ContentElement } from './ElementContent';

interface ContentItemProps {
  element: ContentElement;

  onPage: boolean;

  ghost?: boolean;
}

export const ContentItem = memo(function ContentItem({
  element,
  onPage,
  ghost = false,
}: ContentItemProps) {
  const { store, view } = useCanvas();
  const { id } = element;

  const isReplaced = useStore(store, (state) =>
    state.preview.some((item) => item.replacesIds.includes(id)),
  );
  const isErased = useStore(
    view,
    ({ interaction }) => interaction.kind === 'erasing' && interaction.ids.has(id),
  );
  const isEditing = useStore(view, (state) => state.editing?.element.id === id);

  const follow = useCallback(
    (node: HTMLDivElement) => {
      const { interaction } = view.getState();
      const isSelected = !ghost && store.getState().selection.includes(id);
      if (interaction.kind === 'resizing' && isSelected) {
        const s = previewScaleFor(element, interaction.scale);
        const dx = interaction.anchor.x + (element.x - interaction.anchor.x) * s - element.x;
        const dy = interaction.anchor.y + (element.y - interaction.anchor.y) * s - element.y;
        node.style.transformOrigin = 'top left';
        node.style.translate = `${dx}px ${dy}px`;
        node.style.scale = String(s);
        return;
      }
      const { x, y } =
        interaction.kind === 'moving' && isSelected ? interaction.offset : { x: 0, y: 0 };
      node.style.transformOrigin = '';
      node.style.scale = '';
      node.style.translate = `${x}px ${y}px`;
    },
    [store, view, ghost, id, element],
  );
  const ref = useFollowView<HTMLDivElement>(follow);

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
